const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const ffmpeg = require('fluent-ffmpeg')
const { loadModule, loadFunctions, loadHandler } = require('../regression/helpers.cjs')
const { createFixtures, verifyVideo } = require('../support/media.cjs')

const bundled = require('ffmpeg-static')
const encoder = process.env.LOOPMATE_FFMPEG_PATH || (bundled && fs.existsSync(bundled) ? bundled : 'ffmpeg')
const probe = process.env.LOOPMATE_FFPROBE_PATH || require('ffprobe-static').path
const logs = []
const log = { info(...args) { logs.push(args.join(' ')) }, warn(...args) { logs.push(args.join(' ')) }, error(...args) { logs.push(args.join(' ')) } }
const overrides = { 'electron/utils/logger.ts': { log } }
const safeFs = loadModule('electron/utils/fsSafe.ts', overrides)
const security = loadModule('electron/utils/security.ts', overrides)
const videoUtils = loadModule('electron/utils/ffmpeg/videoProcessor.ts', overrides)
const analysis = loadModule('electron/utils/videoAnalysis.ts', overrides)
ffmpeg.setFfmpegPath(encoder)
ffmpeg.setFfprobePath(probe)

function setup(t) {
  logs.length = 0
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-core-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const inputDir = path.join(directory, "영상 test's files")
  const tempDir = path.join(directory, 'temp')
  fs.mkdirSync(tempDir)
  const fixtures = createFixtures(inputDir, encoder)
  const progress = []
  const context = vm.createContext({
    fs, path, ffmpeg: new Proxy(ffmpeg, {
      apply(target, thisArg, args) {
        const command = Reflect.apply(target, thisArg, args)
        command.on('start', line => logs.push(line))
        command.on('error', (_error, _stdout, stderr) => logs.push(stderr))
        return command
      }
    }), log, Error, setTimeout, clearTimeout,
    app: { getPath: () => tempDir },
    win: { isDestroyed: () => false, webContents: { send(channel, value) { if (channel === 'video:progress') progress.push(value) } } },
    store: { get: (_key, fallback) => fallback },
    lastProgressValue: 0, currentFfmpegCommand: null,
    DEFAULT_VIDEO_WIDTH: 1920, DEFAULT_VIDEO_HEIGHT: 1080, DEFAULT_VIDEO_FPS: 30,
    DEFAULT_VIDEO_EXTENSIONS: ['.mp4'],
    ...safeFs, ...security, ...videoUtils, ...analysis
  })
  loadFunctions('electron/main.ts', ['createJobTempDir', 'sendProgress', 'resetProgress'], context)
  return { context, progress, fixtures, tempDir, inputDir }
}

test('real video loop: duration, integrity, non-overwrite and invalid iterations', { timeout: 90000 }, async t => {
  const { context, fixtures, inputDir, progress } = setup(t)
  const handler = loadHandler('video:process', context)
  const original = fs.readFileSync(fixtures.video)
  for (const iterations of [0, -1, 1.5, '3', Infinity]) {
    await assert.rejects(handler(null, { inputPath: fixtures.video, iterations }), /positive integer/)
  }
  const output = await handler(null, { inputPath: fixtures.video, iterations: 3 })
  assert.equal(path.dirname(output), inputDir)
  verifyVideo(output, encoder, probe, 9)
  const saved = fs.readFileSync(output)
  const second = await handler(null, { inputPath: fixtures.video, iterations: 3 })
  assert.notEqual(output, second)
  verifyVideo(second, encoder, probe, 9)
  assert.deepEqual(fs.readFileSync(output), saved)
  assert.deepEqual(fs.readFileSync(fixtures.video), original)
  assert.equal(progress.at(-1), 100)
})

for (const [mode, effects, mixed] of [
  ['fast matching', false, false],
  ['compatibility mismatched', false, true],
  ['fade mismatched', true, true]
]) {
  test('real concat: ' + mode, { timeout: 90000 }, async t => {
    const { context, fixtures, inputDir, tempDir, progress } = setup(t)
    const handler = loadHandler('video:concat', context)
    const videoPaths = [fixtures.video, mixed ? fixtures.different : fixtures.video2]
    const originals = videoPaths.map(file => fs.readFileSync(file))
    const output = await handler(null, { videoPaths, enableFadeOut: effects, fadeOutDuration: 0.5, enableFadeIn: effects }).catch(error => {
      t.diagnostic(logs.join('\n'))
      throw error
    })
    assert.equal(path.dirname(output), inputDir)
    verifyVideo(output, encoder, probe, 6)
    assert.equal(progress.at(-1), 100)
    assert.deepEqual(fs.readdirSync(path.join(tempDir, 'loopmate')), [])
    videoPaths.forEach((file, i) => assert.deepEqual(fs.readFileSync(file), originals[i]))
    assert.equal(logs.some(line => line.includes('Using FAST MODE: Stream copy')), !mixed)
    assert.equal(logs.some(line => line.includes('Failed to analyze video files')), false)
  })
}
