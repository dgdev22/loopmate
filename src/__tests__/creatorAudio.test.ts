import { describe, expect, it, jest } from '@jest/globals'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
// @ts-expect-error ffprobe-static has no bundled declaration
import ffprobePath from 'ffprobe-static'
import { createCreatorAudioService, renderCreatorAudio } from '../../electron/utils/creatorAudio'
import type { CreatorAudioInput, ProAccess } from '../types/creator'
import { MAX_AUDIO_TARGET_SECONDS } from '../types/creator'

const input: CreatorAudioInput = { audioPaths: ['/a.wav', '/b.wav', '/a.wav'], targetSeconds: 3, format: 'mp3' }

describe('Pro audio authorization', () => {
  it('checks access at execution even for restored queue jobs', async () => {
    let access: ProAccess = 'licensed'
    const render = jest.fn(async () => '/output.mp3')
    const service = createCreatorAudioService({
      getAccess: async () => access, validateFile: p => p, render
    })
    const signal = new AbortController().signal
    expect(await service(input, signal)).toEqual({ ok: true, value: '/output.mp3' })
    expect(render).toHaveBeenCalledWith(input, signal)
    access = 'free'
    expect(await service(input, signal)).toEqual({ ok: false, error: 'notEntitled' })
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid counts, target lengths, formats and paths before rendering', async () => {
    const render = jest.fn(async () => '/output.mp3')
    const service = createCreatorAudioService({
      getAccess: async () => 'preview',
      validateFile: p => { if (!p.startsWith('/')) throw new Error('path'); return p },
      render
    })
    const signal = new AbortController().signal
    for (const invalid of [null, [], 'bad', { ...input, audioPaths: [] }, { ...input, audioPaths: Array(101).fill('/a.wav') },
      { ...input, audioPaths: [3] }, { ...input, audioPaths: [''] }, { ...input, audioPaths: ['a'.repeat(4097)] }, { ...input, audioPaths: ['a\0.wav'] }, { ...input, targetSeconds: '3' }, { ...input, targetSeconds: 0 }, { ...input, targetSeconds: 1.5 },
      { ...input, targetSeconds: Infinity }, { ...input, targetSeconds: MAX_AUDIO_TARGET_SECONDS + 1 },
      { ...input, format: 'wav' }]) {
      expect(await service(invalid, signal)).toEqual({ ok: false, error: 'invalidInput' })
    }
    expect(await service({ ...input, audioPaths: ['invalid.wav'] }, signal)).toEqual({ ok: false, error: 'missingFile' })
    expect(render).not.toHaveBeenCalled()
  })

  it('fails closed when the entitlement provider throws and when access is lost during cancellation', async () => {
    const render = jest.fn(async () => '/output.mp3')
    const controller = new AbortController()
    const service = createCreatorAudioService({
      getAccess: async () => { controller.abort(); return 'licensed' },
      validateFile: p => p, render
    })
    expect(await service(input, controller.signal)).toEqual({ ok: false, error: 'cancelled' })
    const unavailable = createCreatorAudioService({
      getAccess: async () => { throw new Error('offline') }, validateFile: p => p, render
    })
    expect(await unavailable(input, new AbortController().signal)).toEqual({ ok: false, error: 'notEntitled' })
    expect(render).not.toHaveBeenCalled()
  })

  it('cancels after validation or during rendering without exposing media errors', async () => {
    const validationAbort = new AbortController()
    const render = jest.fn(async () => '/output.mp3')
    const first = createCreatorAudioService({
      getAccess: async () => 'licensed',
      validateFile: p => { validationAbort.abort(); return p }, render
    })
    expect(await first(input, validationAbort.signal)).toEqual({ ok: false, error: 'cancelled' })
    expect(render).not.toHaveBeenCalled()
    const renderAbort = new AbortController()
    const second = createCreatorAudioService({
      getAccess: async () => 'licensed', validateFile: p => p,
      render: async () => { renderAbort.abort(); throw new Error('aborted') }
    })
    expect(await second(input, renderAbort.signal)).toEqual({ ok: false, error: 'cancelled' })
  })

  it('does not begin work after cancellation and hides processing error details', async () => {
    const render = jest.fn(async () => { throw new Error('private source path') })
    const service = createCreatorAudioService({ getAccess: async () => 'preview', validateFile: p => p, render })
    const controller = new AbortController()
    controller.abort()
    expect(await service(input, controller.signal)).toEqual({ ok: false, error: 'cancelled' })
    expect(render).not.toHaveBeenCalled()
    expect(await service(input, new AbortController().signal)).toEqual({ ok: false, error: 'processingError' })
  })
})

describe('actual FFmpeg audio export', () => {
  async function fixture<T>(run: (dir: string, paths: string[], binary: string) => Promise<T>) {
    if (!ffmpegPath || !ffprobePath.path) throw new Error('Missing FFmpeg binaries')
    const binary = ffmpegPath
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'loopmate-audio-test-'))
    try {
      const files = [path.join(dir, "track 1's silence.wav"), path.join(dir, 'track 2.wav')]
      for (const [index, output] of files.entries()) {
        // Synthetic silent fixtures with different sample rates and channel counts.
        execFileSync(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
          index === 0 ? 'anullsrc=r=22050:cl=mono' : 'anullsrc=r=48000:cl=stereo',
          '-t', '0.65', '-c:a', 'pcm_s16le', output], { timeout: 15000 })
      }
      return await run(dir, files, binary)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }

  for (const format of ['mp3', 'm4a'] as const) {
    it('exports ' + format.toUpperCase() + ' with only audio and exact target within codec tolerance', async () => {
      await fixture(async (dir, audioPaths, binary) => {
        const progress: number[] = []
        const output = await renderCreatorAudio({ audioPaths, targetSeconds: 3, format }, {
          ffmpegPath: binary, ffprobePath: ffprobePath.path, signal: new AbortController().signal,
          onProgress: value => progress.push(value)
        })
        const info = JSON.parse(execFileSync(ffprobePath.path, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output],
          { encoding: 'utf8', timeout: 10000 }))
        expect(info.streams.map((stream: { codec_type: string }) => stream.codec_type)).toEqual(['audio'])
        expect(Math.abs(Number(info.format.duration) - 3)).toBeLessThan(0.2)
        expect(progress[progress.length - 1]).toBe(100)
        expect(path.extname(output)).toBe('.' + format)
        expect((await fs.readdir(dir)).sort()).toEqual([...audioPaths.map(p => path.basename(p)), path.basename(output)].sort())
      })
    }, 30000)
  }

  it('trims a playlist longer than the target rather than exceeding it', async () => {
    await fixture(async (_, audioPaths, binary) => {
      const output = await renderCreatorAudio({ audioPaths, targetSeconds: 1, format: 'm4a' }, {
        ffmpegPath: binary, ffprobePath: ffprobePath.path, signal: new AbortController().signal
      })
      const seconds = Number(execFileSync(ffprobePath.path, ['-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1', output], { encoding: 'utf8', timeout: 10000 }))
      expect(Math.abs(seconds - 1)).toBeLessThan(0.2)
    })
  }, 30000)

  it('cancels the live second stage and removes all temporary and unfinished output files', async () => {
    await fixture(async (dir, audioPaths, binary) => {
      const controller = new AbortController()
      await expect(renderCreatorAudio({ audioPaths, targetSeconds: 300, format: 'mp3' }, {
        ffmpegPath: binary, ffprobePath: ffprobePath.path, signal: controller.signal,
        onProgress: value => { if (value > 25) controller.abort() }
      })).rejects.toThrow('cancelled')
      expect((await fs.readdir(dir)).sort()).toEqual(audioPaths.map(p => path.basename(p)).sort())
    })
  }, 30000)
  it('cleans up temporary files if FFmpeg cannot decode the audio or cannot start', async () => {
    await fixture(async (dir, audioPaths, binary) => {
      const invalid = path.join(dir, 'corrupted.wav')
      await fs.writeFile(invalid, 'not audio')
      const opts = { ffmpegPath: binary, ffprobePath: ffprobePath.path, signal: new AbortController().signal }
      await expect(renderCreatorAudio({ audioPaths: [invalid], targetSeconds: 2, format: 'mp3' }, opts))
        .rejects.toThrow('FFmpeg audio export failed')
      await expect(renderCreatorAudio({ audioPaths, targetSeconds: 2, format: 'mp3' }, {
        ...opts, ffmpegPath: path.join(dir, 'missing-ffmpeg')
      })).rejects.toThrow()
      expect((await fs.readdir(dir)).sort()).toEqual([...audioPaths.map(p => path.basename(p)), 'corrupted.wav'].sort())
    })
  }, 30000)

  it('uses exclusive copy when hard links are unsupported and deletes cancelled published files', async () => {
    await fixture(async (dir, audioPaths, binary) => {
      const originalLink = fs.link.bind(fs)
      const link = jest.spyOn(fs, 'link').mockRejectedValueOnce(Object.assign(new Error('no hard links'), { code: 'ENOTSUP' }))
      try {
        const opts = { ffmpegPath: binary, ffprobePath: ffprobePath.path, signal: new AbortController().signal }
        const output = await renderCreatorAudio({ audioPaths, targetSeconds: 1, format: 'mp3' }, opts)
        expect((await fs.stat(output)).size).toBeGreaterThan(0)
        await fs.rm(output)
        const controller = new AbortController()
        // On a successful publish, cancellation still removes the completed output.
        link.mockImplementationOnce(async (source, destination) => {
          await originalLink(source, destination)
          controller.abort()
        })
        await expect(renderCreatorAudio({ audioPaths, targetSeconds: 1, format: 'm4a' }, {
          ...opts, signal: controller.signal
        })).rejects.toThrow('cancelled')
        expect((await fs.readdir(dir)).sort()).toEqual(audioPaths.map(p => path.basename(p)).sort())
      } finally { link.mockRestore() }
    })
  }, 30000)

})
