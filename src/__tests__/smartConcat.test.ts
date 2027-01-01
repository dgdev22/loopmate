import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
// @ts-expect-error - ffprobe-static has no type declarations
import ffprobePath from 'ffprobe-static'
import ffmpeg from 'fluent-ffmpeg'
import { analyzeFileSpecs, analyzeVideoFile, canUseStreamCopy, formatAnalysisResult, parseFrameRate } from '../../electron/utils/videoAnalysis'
import { validateFilePaths } from '../../electron/utils/security'

describe('Smart Concat using real tiny FFmpeg fixtures', () => {
  let dir: string
  let first: string
  let matching: string
  let resolution: string
  let sampleRate: string
  let mono: string
  let videoOnly: string
  let audioOnly: string
  let differentCodec: string
  let differentFps: string
  let differentPixelFormat: string
  let differentAudioCodec: string

  function run(args: string[]) {
    if (!ffmpegPath) throw new Error('FFmpeg missing')
    execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 15000, stdio: 'pipe' })
  }
  function video(name: string, opts: { size?: string; rate?: number; channels?: string; fps?: number; codec?: string; pixelFormat?: string; audioCodec?: string } = {}) {
    const file = path.join(dir, name)
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=' + (opts.size ?? '64x64') + ':r=' + (opts.fps ?? 10),
      '-f', 'lavfi', '-i', 'anullsrc=r=' + (opts.rate ?? 44100) + ':cl=' + (opts.channels ?? 'stereo'),
      '-t', '0.5', '-c:v', opts.codec ?? 'libx264', '-threads', '1',
      '-pix_fmt', opts.pixelFormat ?? 'yuv420p', '-c:a', opts.audioCodec ?? 'aac', file])
    return file
  }

  beforeAll(() => {
    if (!ffprobePath.path || !ffmpegPath) throw new Error('FFmpeg binaries missing')
    ffmpeg.setFfprobePath(ffprobePath.path)
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-concat-'))
    first = video('first.mp4')
    matching = video('matching.mp4')
    resolution = video('resolution.mp4', { size: '80x64' })
    sampleRate = video('sample-rate.mp4', { rate: 48000 })
    mono = video('mono.mp4', { channels: 'mono' })
    differentFps = video('fps.mp4', { fps: 12 })
    differentCodec = video('codec.mp4', { codec: 'mpeg4' })
    differentPixelFormat = video('pixel-format.mp4', { pixelFormat: 'yuv444p' })
    differentAudioCodec = video('audio-codec.mp4', { audioCodec: 'ac3' })
    videoOnly = path.join(dir, 'video-only.mp4')
    run(['-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=10', '-t', '0.5', '-an', '-c:v', 'libx264', videoOnly])
    audioOnly = path.join(dir, 'audio-only.m4a')
    run(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.5', '-c:a', 'aac', audioOnly])
  }, 30000)
  afterAll(() => { if (dir) fs.rmSync(dir, { force: true, recursive: true }) })

  it('extracts codec initialization, time base, channels and frame rate from actual input', async () => {
    const spec = await analyzeVideoFile(first)
    expect(spec).toMatchObject({ width: 64, height: 64, videoCodec: 'h264', audioCodec: 'aac', audioSampleRate: 44100, frameRate: 10, audioChannels: 2 })
    expect(spec.videoSignature).toContain('SHA256:')
    expect(spec.audioSignature).toContain('SHA256:')
    expect(spec.streamLayout).toBe('video,audio')
    expect(spec.duration).toBeCloseTo(0.5, 1)
  })

  it('selects stream copy for matching inputs, but not for effects', async () => {
    const result = await analyzeFileSpecs([first, matching])
    expect(result).toMatchObject({ allMatch: true, requiresReencoding: false, mismatches: [] })
    expect(canUseStreamCopy(result, false)).toBe(true)
    expect(canUseStreamCopy(result, true)).toBe(false)
    expect(formatAnalysisResult(result)).toContain('Stream copy mode')
  })

  it('copies two real matching videos to a playable file and decodes both streams', async () => {
    const list = path.join(dir, 'concat.txt')
    fs.writeFileSync(list, [first, matching].map(file => "file '" + file.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'").join('\n') + '\n')
    const output = path.join(dir, 'result.mp4')
    const result = await analyzeFileSpecs([first, matching])
    expect(canUseStreamCopy(result, false)).toBe(true)
    run(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', output])
    const merged = await analyzeVideoFile(output)
    expect(merged.duration).toBeGreaterThanOrEqual(1)
    expect(merged.duration).toBeLessThan(1.2)
    expect(merged.streamLayout).toBe('video,audio')
    run(['-xerror', '-i', output, '-f', 'null', '-'])
  }, 30000)

  it('rejects stream copy for different dimensions', async () => {
    const result = await analyzeFileSpecs([first, resolution])
    expect(result.requiresReencoding).toBe(true)
    expect(result.mismatches.join(' ')).toContain('Resolution')
    expect(canUseStreamCopy(result, false)).toBe(false)
    expect(formatAnalysisResult(result)).toContain('Re-encoding mode')
  })

  it('rejects stream copy for different sample rates or channel count', async () => {
    for (const [other, reason] of [[sampleRate, 'Audio sample rate'], [mono, 'Audio channel count']]) {
      const result = await analyzeFileSpecs([first, other])
      expect(result.requiresReencoding).toBe(true)
      expect(result.mismatches.join(' ')).toContain(reason)
    }
  })

  it('rejects stream copy for different codecs, pixel formats and frame rates', async () => {
    for (const [other, reason] of [[differentCodec, 'Video codec'], [differentAudioCodec, 'Audio codec'],
      [differentPixelFormat, 'Pixel format'], [differentFps, 'Frame rate']]) {
      const result = await analyzeFileSpecs([first, other])
      expect(result.requiresReencoding).toBe(true)
      expect(result.mismatches.join(' ')).toContain(reason)
    }
  }, 30000)

  it('can copy two matching video-only streams, not a mixture of audio and silent video', async () => {
    expect(await analyzeVideoFile(videoOnly)).toMatchObject({ audioCodec: 'none', audioChannels: 0, audioSampleRate: 0, streamLayout: 'video' })
    expect((await analyzeFileSpecs([videoOnly, videoOnly])).allMatch).toBe(true)
    const mixed = await analyzeFileSpecs([first, videoOnly])
    expect(mixed.requiresReencoding).toBe(true)
    expect(mixed.mismatches.join(' ')).toContain('Stream layout')
  })

  it('rejects empty, audio-only, missing and corrupt inputs', async () => {
    await expect(analyzeFileSpecs([])).rejects.toThrow('No video files')
    await expect(analyzeVideoFile(audioOnly)).rejects.toThrow('No video stream')
    await expect(analyzeFileSpecs([path.join(dir, 'missing.mp4')])).rejects.toThrow('Failed to analyze')
    const bad = path.join(dir, 'bad.mp4')
    fs.writeFileSync(bad, 'not a video')
    await expect(analyzeVideoFile(bad)).rejects.toThrow('Failed to analyze video file')
    expect(formatAnalysisResult({ targetSpec: null, specs: [], allMatch: false, requiresReencoding: true, mismatches: [] })).toContain('Target specification unavailable')
  })

  it('parses fractional rates without inventing a rate for missing or invalid data', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97)
    expect(parseFrameRate('29.97')).toBe(29.97)
    for (const invalid of [undefined, '0/0', '10/0', 'bad', '-1', 'Infinity', '10/1/1']) expect(parseFrameRate(invalid)).toBe(0)
  })

  it('rejects line breaks and NUL bytes before paths reach a concat manifest', () => {
    const allowed = new Set(['.mp4'])
    expect(validateFilePaths([first], allowed)).toEqual([first])
    for (const name of ['line\nbreak.mp4', 'line\rbreak.mp4']) {
      expect(() => validateFilePaths([path.join(dir, name)], allowed)).toThrow('line break')
    }
    expect(() => validateFilePaths([path.join(dir, 'bad\0.mp4')], allowed)).toThrow('null byte')
  })
})
