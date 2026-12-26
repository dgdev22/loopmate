const { test: base, expect, _electron } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createFixtures, verifyVideo, verifyColor } = require('../support/media.cjs')
const { version } = require('../../package.json')
const en = require('../../src/locales/en.json')

const root = path.resolve(__dirname, '../..')

// Fail closed: a native smoke test must never silently launch the development Electron.
function packagedExecutable() {
  const output = path.join(root, 'release', version)
  const built = process.platform === 'darwin'
    ? path.join(output, process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'LoopMate.app', 'Contents', 'MacOS', 'LoopMate')
    : process.platform === 'win32'
      ? path.join(output, 'win-unpacked', 'LoopMate.exe')
      : path.join(output, 'linux-unpacked', 'loopmate')
  const executable = path.resolve(process.env.LOOPMATE_PACKAGED_EXECUTABLE || built)
  if (!fs.existsSync(executable)) throw new Error('Packaged executable missing; build first: ' + executable)
  return executable
}

const samePath = (a, b) => fs.realpathSync(a) === fs.realpathSync(b)

async function launch(directory) {
  const profile = path.join(directory, 'profile')
  const temp = path.join(directory, 'temp')
  fs.mkdirSync(profile, { recursive: true })
  fs.mkdirSync(temp, { recursive: true })
  const config = path.join(profile, 'config.json')
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, JSON.stringify({
      settings: { language: 'en' },
      hasAcceptedTerms: true,
      hasCompletedOnboarding: true
    }))
  }
  const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp }
  // Production binary must load its packaged renderer, not the dev server.
  delete env.VITE_DEV_SERVER_URL
  delete env.VITE_E2E
  delete env.NODE_ENV
  delete env.ELECTRON_RUN_AS_NODE
  delete env.FFMPEG_PATH
  delete env.FFPROBE_PATH
  let app
  try {
    app = await _electron.launch({
      executablePath: packagedExecutable(),
      args: ['--user-data-dir=' + profile, '--lang=en-US'],
      env,
      timeout: 45_000
    })
    const info = await app.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      version: app.getVersion(),
      userData: app.getPath('userData'),
      temp: app.getPath('temp'),
      resources: process.resourcesPath
    }))
    expect(info.packaged).toBe(true)
    expect(info.version).toBe(version)
    expect(samePath(info.userData, profile), 'Must not use the real user profile').toBe(true)
    expect(samePath(info.temp, temp), 'Must not use the real temp directory').toBe(true)
    const isMain = page => /\/dist\/index\.html(?:$|[?#])/.test(page.url())
    await expect.poll(() => app.windows().some(isMain)).toBe(true)
    const page = app.windows().find(isMain)
    await expect(page.getByTestId('app-title')).toBeVisible()
    await expect(page.getByTestId('tab-image-music')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => typeof window.electronAPI?.createFromImage)).toBe('function')
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    // Discover the encoder from the actual package, not a system installation.
    const unpacked = path.join(info.resources, 'app.asar.unpacked', 'node_modules')
    const suffix = process.platform === 'win32' ? '.exe' : ''
    const encoder = path.join(unpacked, 'ffmpeg-static', 'ffmpeg' + suffix)
    const probe = path.join(unpacked, 'ffprobe-static', 'bin', process.platform, process.arch, 'ffprobe' + suffix)
    expect(fs.existsSync(encoder), 'Packaged FFmpeg must exist').toBe(true)
    expect(fs.existsSync(probe), 'Packaged FFprobe must exist').toBe(true)
    if (process.platform === 'darwin') {
      // Rosetta can hide accidentally bundled x64 binaries on ARM runners.
      const { execFileSync } = require('node:child_process')
      for (const binary of [encoder, probe]) {
        const architectures = execFileSync('lipo', ['-archs', binary], { encoding: 'utf8' }).trim().split(/\s+/)
        expect(architectures).toContain(process.arch === 'arm64' ? 'arm64' : 'x86_64')
      }
    }
    return { app, page, encoder, probe, temp }
  } catch (error) {
    await app?.close()
    throw error
  }
}

const test = base.extend({
  candidate: async ({}, use, testInfo) => {
    // Make file paths challenging on all target OSes.
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-native-'))
    const input = path.join(directory, "영상 test's files")
    let session
    const logs = []
    try {
      session = await launch(directory)
      session.app.process().stdout?.on('data', data => logs.push(data.toString()))
      session.app.process().stderr?.on('data', data => logs.push(data.toString()))
      const fixtures = createFixtures(input, session.encoder)
      await use({ directory, input, fixtures, ...session })
    } finally {
      if (session && testInfo.status !== testInfo.expectedStatus) {
        try { await session.page.screenshot({ path: testInfo.outputPath('failure.png') }) } catch { /* app may have crashed */ }
        await testInfo.attach('electron-output', { body: logs.join(''), contentType: 'text/plain' })
      }
      try {
        await session?.app.close()
      } finally {
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
    }
  }
})

// Native dialogs are the only substituted UI boundary. The actual renderer,
// preload, IPC handlers, store and bundled FFmpeg execute unchanged.
async function choose(candidate, label, paths) {
  await candidate.app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
  }, paths)
  await candidate.page.getByText(label, { exact: true }).click()
}

function check(candidate, output, duration, tolerance) {
  expect(path.dirname(output)).toBe(candidate.input)
  verifyVideo(output, candidate.encoder, candidate.probe, duration, tolerance)
}

function assertClean(candidate) {
  const dir = path.join(candidate.temp, 'loopmate')
  expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([])
}

test('packaged UI: playlist, queue, saved path, history and restart', async ({ candidate }) => {
  const { page, fixtures: f, directory, app } = candidate
  const original = fs.readFileSync(f.audio)
  await choose(candidate, en.playlist.cover, [f.cover])
  await choose(candidate, en.buttons.addMusic, [f.audio, f.audio2])
  await page.getByRole('button', { name: en.buttons.addToQueueWithMusic.replace('{{count}}', '2'), exact: true }).click()
  const output = path.join(candidate.input, 'track one.mp4')
  await expect(page.getByTitle(output, { exact: true })).toBeVisible({ timeout: 90_000 })
  check(candidate, output, 6, 1.25)
  expect(fs.readFileSync(f.audio)).toEqual(original)
  assertClean(candidate)
  // Verify the renderer persisted the actual output in both its job queue and history.
  await expect.poll(() => page.evaluate(async file => {
    const result = await window.electronAPI.getQueue()
    return result.queue.some(job => job.status === 'completed' && job.result === file)
  }, output)).toBe(true)
  await page.getByRole('button', { name: 'History tab', exact: true }).click()
  await expect(page.getByTitle(output, { exact: true })).toBeVisible()
  expect(await page.evaluate(() =>
    window.electronAPI.setAudioQuality({ quality: 'medium' }))).toEqual({ success: true })
  await app.close()
  const restarted = await launch(directory)
  try {
    await expect(restarted.page.getByTitle(output, { exact: true })).toBeVisible()
    expect(await restarted.page.evaluate(() => window.electronAPI.getAudioQuality())).toEqual({ quality: 'medium' })
    await restarted.page.getByRole('button', { name: 'History tab', exact: true }).click()
    await expect(restarted.page.getByTitle(output, { exact: true })).toBeVisible()
    // Native missing-file result is surfaced by the real renderer without launching an OS player.
    fs.unlinkSync(output)
    await restarted.page.getByRole('button', { name: en.buttons.openFile, exact: true }).click()
    await expect(restarted.page.getByRole('alert').filter({ hasText: en.errors.outputFileMissing })).toBeVisible()
  } finally {
    await restarted.app.close()
  }
})

test('packaged UI: video loop repeats the requested number of times', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  await page.getByTestId('menu-loop').click()
  await choose(candidate, en.labels.selectLoopVideo, [f.video])
  const tab = page.getByTestId('tab-loop')
  await tab.getByRole('spinbutton').fill('3')
  await tab.getByRole('button', { name: en.buttons.addToQueue, exact: true }).click()
  const output = path.join(candidate.input, 'clip one_looped_3x.mp4')
  await expect(page.getByTitle(output, { exact: true })).toBeVisible({ timeout: 90_000 })
  check(candidate, output, 9)
})

test('packaged UI: reorder and concatenate matching clips', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-concat').click()
  await choose(candidate, en.buttons.addVideo, [f.video, f.video2])
  const clips = page.getByTestId('concat-clip')
  await expect(clips.first().getByRole('button', { name: en.trim.moveUp })).toBeDisabled()
  await clips.last().getByRole('button', { name: en.trim.moveUp }).click()
  await expect(clips.first()).toContainText('clip two.mp4')
  await page.getByRole('button', { name: en.buttons.addToQueueWithVideos.replace('{{count}}', '2'), exact: true }).click()
  const output = path.join(candidate.input, 'clip two_merged.mp4')
  await expect(page.getByTitle(output, { exact: true })).toBeVisible({ timeout: 90_000 })
  check(candidate, output, 6)
  verifyColor(output, candidate.encoder, 0.5, 'green')
  verifyColor(output, candidate.encoder, 3.5, 'red')
  assertClean(candidate)
})

test('packaged IPC: compatible normalization and fade effects with different formats', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const output = await page.evaluate(videoPaths => window.electronAPI.concatVideos({
    videoPaths, enableFadeOut: true, fadeOutDuration: 0.5, enableFadeIn: true, enablePadding: false
  }), [f.video, f.different])
  check(candidate, output, 6)
  assertClean(candidate)
})

test('packaged IPC: audio without image, filename collisions and error recovery', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const corrupt = path.join(candidate.input, 'corrupt.mp3')
  fs.writeFileSync(corrupt, 'not audio')
  await expect(page.evaluate(audioPath => window.electronAPI.createFromImage({
    imagePath: '', audioPath, enableFadeOut: false
  }), corrupt)).rejects.toThrow()
  assertClean(candidate)
  const create = () => page.evaluate(async audioPath => {
    const progress = []
    const dispose = window.electronAPI.onProgress(p => progress.push(p))
    try {
      const result = JSON.parse(await window.electronAPI.createFromImage({ imagePath: '', audioPath, enableFadeOut: false }))
      return { ...result, progress }
    } finally { dispose() }
  }, f.audio)
  const first = await create()
  check(candidate, first.outputPath, 3, 1.25)
  expect(first.progress.at(-1)).toBe(100)
  expect(first.progress.every((value, i, list) => value >= 0 && value <= 100 && (i === 0 || value >= list[i - 1]))).toBe(true)
  const original = fs.readFileSync(first.outputPath)
  const second = await create()
  expect(second.outputPath).not.toBe(first.outputPath)
  check(candidate, second.outputPath, 3, 1.25)
  expect(fs.readFileSync(first.outputPath)).toEqual(original)
  assertClean(candidate)
})

test('packaged IPC: video padding adds a playable gap', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const output = await page.evaluate(videoPaths => window.electronAPI.concatVideos({
    videoPaths, enableFadeOut: false, enablePadding: true, paddingDuration: 1
  }), [f.video, f.video2])
  check(candidate, output, 7)
  assertClean(candidate)
})

test('packaged IPC: short audio playlist with fade and padding', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const result = await page.evaluate(async ({ cover, audio, audio2 }) =>
    JSON.parse(await window.electronAPI.createFromImage({
      imagePath: cover, audioPath: [audio, audio2], enableFadeOut: true,
      fadeOutDuration: 0.5, enablePadding: true, paddingDuration: 1
    })), f)
  check(candidate, result.outputPath, 7, 1.25)
  expect(result.timestamps).toContain('00:00 - track one')
  expect(result.timestamps).toContain('track two')
  assertClean(candidate)
})


test('packaged UI: trim a selected non-keyframe range and show the saved result', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const original = fs.readFileSync(f.sequence)
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-trim').click()
  const submit = page.getByTestId('trim-submit')
  await expect(submit).toBeDisabled()
  await choose(candidate, en.trim.select, [f.sequence])
  await expect(page.getByTestId('trim-end')).toHaveValue('3')
  await page.getByTestId('trim-start').fill('1.25')
  await page.getByTestId('trim-end').fill('1')
  await expect(submit).toBeDisabled()
  await page.getByTestId('trim-end').fill('2.75')
  await expect(page.getByTestId('trim-result-duration')).toContainText('1.5')
  await submit.click()
  const output = path.join(candidate.input, 'color sequence_trimmed.mp4')
  await expect(page.getByTitle(output, { exact: true })).toBeVisible({ timeout: 90_000 })
  check(candidate, output, 1.5, 0.15)
  verifyColor(output, candidate.encoder, 0.15, 'green')
  verifyColor(output, candidate.encoder, 1.15, 'blue')
  expect(fs.readFileSync(f.sequence)).toEqual(original)
  await expect.poll(() => page.evaluate(async file => {
    const { queue } = await window.electronAPI.getQueue()
    return queue.some(job => job.type === 'video-trim' && job.status === 'completed' &&
      job.params.trimStart === 1.25 && job.params.trimEnd === 2.75 && job.result === file)
  }, output)).toBe(true)
  await page.getByRole('button', { name: 'History tab', exact: true }).click()
  await expect(page.getByTitle(output, { exact: true })).toBeVisible()
  expect(fs.readdirSync(candidate.input).filter(file => file.startsWith('.loopmate-trim-'))).toEqual([])
})

test('packaged IPC: rejects invalid trim range and saves a video with no audio stream', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const before = fs.readdirSync(candidate.input).sort()
  await expect(page.evaluate(inputPath => window.electronAPI.trimVideo({
    inputPath, start: 2, end: 1
  }), f.silent)).rejects.toThrow()
  expect(fs.readdirSync(candidate.input).sort()).toEqual(before)
  const output = await page.evaluate(inputPath => window.electronAPI.trimVideo({
    inputPath, start: 1.25, end: 2.75
  }), f.silent)
  expect(path.dirname(output)).toBe(candidate.input)
  verifyVideo(output, candidate.encoder, candidate.probe, 1.5, 0.15, false)
  verifyColor(output, candidate.encoder, 0.15, 'green')
  verifyColor(output, candidate.encoder, 1.15, 'blue')
  expect(fs.readdirSync(candidate.input).filter(file => file.startsWith('.loopmate-trim-'))).toEqual([])
})

test('packaged UI: choose a 10-hour preset, then export a short exact-duration repeated playlist', async ({ candidate }) => {
  const { page, fixtures: f } = candidate
  const original = fs.readFileSync(f.audio)
  await choose(candidate, en.buttons.addMusic, [f.audio, f.audio2])
  await expect(page.getByTestId('playlist-source-duration')).not.toContainText(en.common.loading)
  await page.getByTestId('playlist-length-10h').click()
  await expect(page.getByTestId('playlist-output-duration')).toHaveText('10:00:00')
  await page.getByTestId('playlist-length-custom').click()
  await page.getByTestId('playlist-custom-minutes').fill('0.15')
  await expect(page.getByTestId('playlist-output-duration')).toHaveText('00:09')
  await page.getByTestId('playlist-submit').click()
  const output = path.join(candidate.input, 'track one_playlist_9s.mp4')
  await expect(page.getByTitle(output, { exact: true })).toBeVisible({ timeout: 90_000 })
  check(candidate, output, 9, 0.15)
  expect(fs.readFileSync(f.audio)).toEqual(original)
  await expect.poll(() => page.evaluate(async file => {
    const { queue } = await window.electronAPI.getQueue()
    return queue.some(job => job.status === 'completed' && job.params.targetDurationSeconds === 9 && job.result === file)
  }, output)).toBe(true)
  await page.getByRole('button', { name: 'History tab', exact: true }).click()
  await expect(page.getByTitle(output, { exact: true })).toBeVisible()
  expect(fs.readdirSync(candidate.input).filter(file => file.startsWith('.loopmate-playlist-'))).toEqual([])
})
