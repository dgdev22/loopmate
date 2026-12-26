const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { execFileSync } = require('node:child_process')
const ffmpeg = require('fluent-ffmpeg')
const { loadModule, loadFunctions, loadHandler } = require('../regression/helpers.cjs')
const { verifyVideo, verifyColor } = require('../support/media.cjs')

const bundled = require('ffmpeg-static')
const encoder = process.env.LOOPMATE_FFMPEG_PATH || (bundled && fs.existsSync(bundled) ? bundled : 'ffmpeg')
const probe = process.env.LOOPMATE_FFPROBE_PATH || require('ffprobe-static').path
ffmpeg.setFfmpegPath(encoder)
ffmpeg.setFfprobePath(probe)
const log = { info() {}, warn() {}, error(...args) { if (process.env.LOOPMATE_TEST_DEBUG) console.error(...args) } }
const overrides = { 'electron/utils/logger.ts': { log } }
const { createLongPlaylist, repeatedTimestamps } = loadModule('electron/utils/ffmpeg/longPlaylist.ts', overrides)
const security = loadModule('electron/utils/security.ts', overrides)

function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-long-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const input = path.join(directory, "플레이리스트 test's files")
  fs.mkdirSync(input)
  const audio1 = path.join(input, 'one.wav')
  const audio2 = path.join(input, 'two.wav')
  const cover = path.join(input, 'cover.png')
  // Non-musical isolated test signals distinguish the two tracks, including mixed sample rates.
  for (const [file, frequency, rate] of [[audio1, 440, 44100], [audio2, 880, 48000]]) {
    execFileSync(encoder, ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:sample_rate=${rate}:duration=2`, '-c:a', 'pcm_s16le', file], { timeout: 15000 })
  }
  execFileSync(encoder, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64', '-frames:v', '1', cover], { timeout: 15000 })
  const progress = []
  const context = vm.createContext({
    path, fs, ffmpeg, log, Error, AbortController, activePlaylistController: null,
    DEFAULT_AUDIO_EXTENSIONS: ['.wav'], DEFAULT_IMAGE_EXTENSIONS: ['.png'],
    DEFAULT_VIDEO_WIDTH: 64, DEFAULT_VIDEO_HEIGHT: 64, lastProgressValue: 0,
    store: { get: (_key, fallback) => fallback },
    win: { isDestroyed: () => false, webContents: { send(channel, value) { if (channel === 'video:progress') progress.push(value) } } },
    currentFfmpegCommand: null, createLongPlaylist, ...security,
    getAudioQualityConfig: () => ({ bitrate: '128k', sampleRate: '44100' })
  })
  loadFunctions('electron/main.ts', ['sendProgress', 'resetProgress'], context)
  const handler = loadHandler('video:create-from-image', context)
  const source = [audio1, audio2].map(file => fs.readFileSync(file))
  return { input, audio1, audio2, cover, progress, handler, source }
}

function frequencyAt(file, start) {
  const samples = execFileSync(encoder, ['-v', 'error', '-ss', String(start), '-i', file,
    '-t', '0.2', '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { timeout: 15000 })
  assert.ok(samples.length >= 3000, 'Expected decoded audio samples')
  let crossings = 0, previous = samples.readInt16LE(0), power = 0
  for (let i = 2; i < samples.length; i += 2) {
    const next = samples.readInt16LE(i)
    if (next >= 0 && previous < 0) crossings++
    power += next * next
    previous = next
  }
  return { frequency: crossings / (samples.length / 2 / 8000), rms: Math.sqrt(power / (samples.length / 2)) }
}
function checkTone(file, start, expected) {
  const { frequency, rms } = frequencyAt(file, start)
  assert.ok(Math.abs(frequency - expected) < 30 && rms > 100, `Expected ${expected} Hz at ${start}, got ${frequency} Hz, amplitude ${rms}`)
}
function assertClean(input) {
  assert.ok(!fs.readdirSync(input).some(name => name.startsWith('.loopmate-playlist-')))
}

test('timed playlist IPC: repeat mixed tracks in order, trim to exact target, retain original files', { timeout: 90000 }, async t => {
  const f = setup(t)
  const request = { imagePath: f.cover, audioPath: [f.audio1, f.audio2], targetDurationSeconds: 9, enableFadeOut: false }
  const { outputPath, timestamps } = JSON.parse(await f.handler(null, request))
  assert.equal(path.dirname(outputPath), f.input)
  verifyVideo(outputPath, encoder, probe, 9, 0.15)
  verifyColor(outputPath, encoder, 0.5, 'blue')
  for (const [start, hz] of [[0.5, 440], [2.5, 880], [4.5, 440], [6.5, 880], [8.5, 440]]) checkTone(outputPath, start, hz)
  assert.equal(timestamps, '00:00 - one\n00:02 - two\n00:04 - one\n00:06 - two\n00:08 - one')
  assert.equal(f.progress.at(-1), 100)
  assert.ok(f.progress.every((value, i, all) => i === 0 || value >= all[i - 1]))
  const originalOutput = fs.readFileSync(outputPath)
  const second = JSON.parse(await f.handler(null, request))
  assert.notEqual(second.outputPath, outputPath)
  assert.deepEqual(fs.readFileSync(outputPath), originalOutput)
  assert.deepEqual([f.audio1, f.audio2].map(file => fs.readFileSync(file)), f.source)
  assertClean(f.input)
})

test('timed playlist IPC: preserves the gap at each track and the cycle boundary', { timeout: 90000 }, async t => {
  const f = setup(t)
  const { outputPath, timestamps } = JSON.parse(await f.handler(null, {
    imagePath: '', audioPath: [f.audio1, f.audio2], targetDurationSeconds: 8, enablePadding: true, paddingDuration: 0.5,
    enableFadeOut: true, fadeOutDuration: 0.3
  }))
  verifyVideo(outputPath, encoder, probe, 8, 0.15)
  checkTone(outputPath, 0.4, 440)
  assert.ok(frequencyAt(outputPath, 2.1).rms < 100, 'First track gap')
  checkTone(outputPath, 2.9, 880)
  assert.ok(frequencyAt(outputPath, 4.6).rms < 100, 'Cycle boundary gap')
  checkTone(outputPath, 5.4, 440)
  assert.ok(timestamps.includes('00:05 - one'))
  assertClean(f.input)
})

test('timed playlist IPC: rejects bad durations and missing/corrupt inputs, then recovers with a single track', { timeout: 90000 }, async t => {
  const f = setup(t)
  const corrupt = path.join(f.input, 'corrupt.wav')
  fs.writeFileSync(corrupt, 'not audio')
  const before = fs.readdirSync(f.input).sort()
  for (const targetDurationSeconds of [0, -1, 43201, NaN, Infinity, '9', null]) {
    await assert.rejects(f.handler(null, { audioPath: [f.audio1], targetDurationSeconds }), /Could not create/)
  }
  for (const audioPath of [[], [f.audio1, corrupt], [path.join(f.input, 'missing.wav')]]) {
    await assert.rejects(f.handler(null, { audioPath, targetDurationSeconds: 5 }), /Could not create/)
  }
  assert.deepEqual(fs.readdirSync(f.input).sort(), before)
  const { outputPath } = JSON.parse(await f.handler(null, { audioPath: f.audio1, targetDurationSeconds: 5 }))
  verifyVideo(outputPath, encoder, probe, 5, 0.15)
  checkTone(outputPath, 4.5, 440)
  assertClean(f.input)
})

test('cancelled long playlist does not publish a partial result', { timeout: 90000 }, async t => {
  const f = setup(t)
  const before = fs.readdirSync(f.input).sort()
  const controller = new AbortController()
  await assert.rejects(createLongPlaylist({
    audioPaths: [f.audio1, f.audio2], targetSeconds: 15, paddingSeconds: 0, fadeSeconds: 0,
    bitrate: '128k', sampleRate: '44100', width: 64, height: 64,
    signal: controller.signal, onCommand(command) { if (command) controller.abort() }
  }))
  assert.deepEqual(fs.readdirSync(f.input).sort(), before)
})

test('10-hour schedule produces ordered chapter starts without materializing thousands of repeated tracks', () => {
  const files = ['/test/one.wav', '/test/two.wav']
  const chapters = repeatedTimestamps(files, [180, 180], 0, 360, 36000).split('\n')
  assert.equal(chapters.length, 200)
  assert.equal(chapters[0], '00:00 - one')
  assert.equal(chapters.at(-1), '09:57:00 - two')
  const bounded = repeatedTimestamps(files, [1, 1], 0, 2, 36000).split('\n')
  assert.ok(bounded.length <= 500)
})
