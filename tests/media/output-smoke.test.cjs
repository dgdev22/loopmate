const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { execFileSync } = require('node:child_process')
const ffmpeg = require('fluent-ffmpeg')
const { loadModule, loadFunctions, loadHandler } = require('../regression/helpers.cjs')
const { verifyVideo } = require('../support/media.cjs')

const bundledFfmpeg = require('ffmpeg-static')
const encoder = process.env.LOOPMATE_FFMPEG_PATH ||
  (bundledFfmpeg && fs.existsSync(bundledFfmpeg) ? bundledFfmpeg : 'ffmpeg')
const probe = process.env.LOOPMATE_FFPROBE_PATH || require('ffprobe-static').path
ffmpeg.setFfmpegPath(encoder)
ffmpeg.setFfprobePath(probe)
const messages = []
const log = { info(...args) { messages.push(args.join(' ')) }, warn(...args) { messages.push(args.join(' ')) }, error(...args) { messages.push(args.join(' ')) } }
const overrides = { 'electron/utils/logger.ts': { log } }
const safeFs = loadModule('electron/utils/fsSafe.ts', overrides)
const audio = loadModule('electron/utils/ffmpeg/audioProcessor.ts', overrides)
const metadata = loadModule('electron/utils/ffmpeg/metadataAnalyzer.ts', overrides)
const optimizer = loadModule('electron/utils/ffmpeg/playlistOptimizer.ts', overrides)
const security = loadModule('electron/utils/security.ts', overrides)
const { writeBlackStill } = loadModule('electron/utils/ffmpeg/stillImage.ts', overrides)

for (const scenario of [
  { name: 'single audio', count: 1 },
  { name: 'single audio without a cover', count: 1, noCover: true },
  { name: 'multi-track playlist (issue #1)', count: 2 },
  { name: 'segmented playlist with fade', count: 2, segmented: true }
]) {
  test(`real FFmpeg: ${scenario.name} produces a playable video that survives cleanup`, { timeout: 60000 }, async t => {
    messages.length = 0
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-media-'))
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const inputDir = path.join(directory, '음악')
    const tempDir = path.join(directory, 'temp')
    fs.mkdirSync(inputDir)
    fs.mkdirSync(tempDir)
    const imagePath = path.join(inputDir, 'cover.png')
    execFileSync(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64',
      '-frames:v', '1', imagePath], { timeout: 15000 })
    const input = path.join(inputDir, 'track.mp3')
    // Silent fixtures only; no external audio or copyrighted music is used.
    execFileSync(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
      '-t', '3', '-c:a', 'libmp3lame', input], { timeout: 15000 })
    const input2 = path.join(inputDir, 'second.mp3')
    fs.copyFileSync(input, input2)
    const original = fs.readFileSync(input)
    const context = vm.createContext({
      fs, path, ffmpeg, log, Error, writeBlackStill,
      app: { getPath: () => tempDir },
      win: { isDestroyed: () => false, webContents: { send() {} } },
      lastProgressValue: 0,
      currentFfmpegCommand: null,
      DEFAULT_VIDEO_WIDTH: 1920, DEFAULT_VIDEO_HEIGHT: 1080,
      DEFAULT_IMAGE_EXTENSIONS: ['.png'],
      store: { get: (_key, fallback) => fallback },
      getAudioQualityConfig: () => ({ codec: 'aac', bitrate: '192k', sampleRate: '44100' }),
      ...safeFs,
      validateAudioFile: metadata.validateAudioFile,
      validateImageFilePath: security.validateImageFilePath,
      concatenateAudios: audio.concatenateAudios,
      AppError: class AppError extends Error {
        constructor(code, message) { super(message); this.code = code }
      },
      ErrorCode: { UNKNOWN_ERROR: 0, VIDEO_PROCESSING_FAILED: 1 },
      serializeErrorForIPC: error => error.message,
      require: name => {
        if (name !== './utils/ffmpeg/playlistOptimizer.js') throw new Error(`Unexpected module: ${name}`)
        // Force each strategy on short fixtures while running its real production encoder.
        return { ...optimizer, shouldUseSegmentedOptimization: async () => !!scenario.segmented }
      }
    })
    loadFunctions('electron/utils/ffmpeg/videoProcessor.ts', ['getSafeOutputPath', 'cleanupTempFiles'], context)
    loadFunctions('electron/main.ts', [
      'createJobTempDir', 'sendProgress', 'resetProgress', 'formatTimestamp',
      'removeExtension', 'generateTimestamps', 'cleanupAudioTempFiles'
    ], context)
    const handler = loadHandler('video:create-from-image', context)
    const result = JSON.parse(await handler(null, {
      imagePath: scenario.noCover ? '' : imagePath, audioPath: [input, input2].slice(0, scenario.count),
      enableFadeOut: !!scenario.segmented, fadeOutDuration: 1,
      enablePadding: false
    }))
    assert.equal(path.dirname(result.outputPath), inputDir)
    assert.ok(fs.statSync(result.outputPath).size > 0)
    try { verifyVideo(result.outputPath, encoder, probe, scenario.count * 3, 1.25) }
    catch (error) { t.diagnostic(messages.join('\n')); throw error }
    assert.deepEqual(fs.readdirSync(path.join(tempDir, 'loopmate')), [])
    assert.deepEqual(fs.readFileSync(input), original)
    assert.deepEqual(fs.readFileSync(input2), original)
  })
}
