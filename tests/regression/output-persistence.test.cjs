const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { loadModule, loadFunctions, loadHandler } = require('./helpers.cjs')

function createFixture(t, { segmented = false, failEncoding = false, failMerge = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-regression-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const inputDir = path.join(dir, '음악.mp3 folder')
  const tempDir = path.join(dir, 'temp')
  fs.mkdirSync(inputDir)
  fs.mkdirSync(tempDir)
  const inputs = [path.join(inputDir, "first 'track.MP3"), path.join(inputDir, 'second.mp3')]
  for (const file of inputs) fs.writeFileSync(file, 'original audio')
  const outputs = []
  const progress = []
  const log = { info() {}, warn() {}, error() {} }

  function ffmpeg() {
    const handlers = {}
    const commandInputs = []
    const command = new Proxy({}, {
      get(_target, key) {
        if (key === 'on') return (event, fn) => { handlers[event] = fn; return command }
        if (key === 'input') return file => { commandInputs.push(file); return command }
        if (key === 'save') return file => {
          queueMicrotask(() => {
            if (failEncoding && commandInputs.some(input => typeof input === 'string' && /\.mp3$/i.test(input))) {
              handlers.error(new Error('encoder failed'), '', 'encoder failed')
              return
            }
            fs.writeFileSync(file, 'encoded video')
            outputs.push(file)
            handlers.end?.()
          })
          return command
        }
        return () => command
      }
    })
    return command
  }
  ffmpeg.ffprobe = (_file, callback) => queueMicrotask(() => callback(null, { format: { duration: 10 } }))

  const optimizer = {
    shouldUseSegmentedOptimization: async () => segmented,
    createPlaylistWithSegments: async options => {
      fs.writeFileSync(path.join(options.tempDir, 'segment.mp4'), 'temporary')
      if (failEncoding) throw new Error('encoder failed')
      fs.writeFileSync(options.outputPath, 'encoded video')
      outputs.push(options.outputPath)
      return options.outputPath
    }
  }
  const context = vm.createContext({
    fs, path, ffmpeg, log, queueMicrotask, Error, writeBlackStill: loadModule('electron/utils/ffmpeg/stillImage.ts').writeBlackStill,
    require: name => {
      if (name === './utils/ffmpeg/playlistOptimizer.js') return optimizer
      throw new Error(`Unexpected module: ${name}`)
    },
    app: { getPath: () => tempDir },
    win: { isDestroyed: () => false, webContents: { send: (_event, value) => progress.push(value) } },
    lastProgressValue: 0,
    currentFfmpegCommand: null,
    DEFAULT_VIDEO_WIDTH: 1920,
    DEFAULT_VIDEO_HEIGHT: 1080,
    store: { get: (_key, fallback) => fallback },
    getAudioQualityConfig: () => ({ codec: 'aac', bitrate: '192k', sampleRate: '44100' }),
    validateAudioFile: async () => ({ valid: true, duration: 10 }),
    concatenateAudios: async (_inputs, output) => {
      fs.writeFileSync(output, 'merged audio')
      if (failMerge) throw new Error('merge failed')
    },
    safeRm: async (file, options = {}) => fs.promises.rm(file, { force: true, ...options }),
    safeRmSync: (file, options = {}) => fs.rmSync(file, { force: true, ...options }),
    AppError: class AppError extends Error {
      constructor(code, message) { super(message); this.code = code }
    },
    ErrorCode: { UNKNOWN_ERROR: 0, VIDEO_PROCESSING_FAILED: 1 },
    serializeErrorForIPC: error => error.message
  })
  loadFunctions('electron/utils/ffmpeg/videoProcessor.ts', ['getSafeOutputPath', 'cleanupTempFiles'], context)
  loadFunctions('electron/main.ts', [
    'createJobTempDir', 'sendProgress', 'resetProgress', 'formatTimestamp',
    'removeExtension', 'generateTimestamps', 'cleanupAudioTempFiles'
  ], context)
  const handler = loadHandler('video:create-from-image', context)
  return { handler, dir, inputDir, tempDir, inputs, outputs, progress }
}

for (const scenario of [
  { name: 'single track', count: 1 },
  { name: 'multiple tracks without effects (issue #1)', count: 2 },
  { name: 'multiple tracks with short-track effects', count: 2, effects: true },
  { name: 'segmented playlist', count: 2, effects: true, segmented: true }
]) {
  test(`${scenario.name}: output survives real temporary-directory cleanup`, async t => {
    const fixture = createFixture(t, scenario)
    const result = JSON.parse(await fixture.handler(null, {
      imagePath: '', audioPath: fixture.inputs.slice(0, scenario.count),
      enableFadeOut: !!scenario.effects, enablePadding: !!scenario.effects
    }))
    assert.equal(path.dirname(result.outputPath), fixture.inputDir)
    assert.equal(path.basename(result.outputPath), "first 'track.mp4")
    assert.equal(fs.readFileSync(result.outputPath, 'utf8'), 'encoded video')
    assert.deepEqual(fs.readdirSync(path.join(fixture.tempDir, 'loopmate')), [])
    for (const file of fixture.inputs) assert.equal(fs.readFileSync(file, 'utf8'), 'original audio')
    if (scenario.count > 1) assert.match(result.timestamps, /00:00 - first 'track/)
  })
}

test('does not overwrite an existing video, including numbered duplicates', async t => {
  const fixture = createFixture(t)
  const existing = path.join(fixture.inputDir, "first 'track.mp4")
  const numbered = path.join(fixture.inputDir, "first 'track (1).mp4")
  fs.writeFileSync(existing, 'keep original')
  fs.writeFileSync(numbered, 'keep numbered')
  const result = JSON.parse(await fixture.handler(null, { audioPath: fixture.inputs, enableFadeOut: false }))
  assert.equal(path.basename(result.outputPath), "first 'track (2).mp4")
  assert.equal(fs.readFileSync(existing, 'utf8'), 'keep original')
  assert.equal(fs.readFileSync(numbered, 'utf8'), 'keep numbered')
  assert.ok(fs.existsSync(result.outputPath))
})

test('accepts a single audio path string and preserves the JSON response contract', async t => {
  const fixture = createFixture(t)
  const result = JSON.parse(await fixture.handler(null, { audioPath: fixture.inputs[0] }))
  assert.equal(typeof result.outputPath, 'string')
  assert.equal(fs.existsSync(result.outputPath), true)
})

for (const failure of [
  { name: 'audio merge', failMerge: true },
  { name: 'normal encoding', failEncoding: true },
  { name: 'segmented encoding', failEncoding: true, segmented: true }
]) {
  test(`${failure.name} failure rejects and cleans temporary files`, async t => {
    const fixture = createFixture(t, failure)
    await assert.rejects(fixture.handler(null, {
      audioPath: fixture.inputs, enableFadeOut: true
    }), /failed/)
    assert.deepEqual(fs.readdirSync(path.join(fixture.tempDir, 'loopmate')), [])
    for (const file of fixture.inputs) assert.equal(fs.readFileSync(file, 'utf8'), 'original audio')
  })
}
