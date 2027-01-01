import { describe, expect, it } from '@jest/globals'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'
// @ts-expect-error - ffprobe-static has no type definitions
import ffprobePath from 'ffprobe-static'
import { iterationsForTargetDuration, streamLoopOption } from '../lib/loopDuration'

describe('real FFmpeg loop smoke test', () => {
  it('stream-copies a tiny video with silent audio to the requested minimum length', () => {
    const binary = ffmpegPath
    if (!binary || !ffprobePath.path) throw new Error('Missing FFmpeg/FFprobe binary')
    const dir = mkdtempSync(join(tmpdir(), 'loopmate-smoke-'))
    const input = join(dir, 'input.mp4')
    const output = join(dir, 'output.mp4')
    const run = (args: string[]) => execFileSync(binary, args, { timeout: 15000, stdio: 'pipe' })
    const probe = (path: string) => JSON.parse(execFileSync(ffprobePath.path,
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
      { timeout: 10000, encoding: 'utf8' }))
    try {
      run(['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=10',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', input])
      const inputInfo = probe(input)
      const iterations = iterationsForTargetDuration(Number(inputInfo.format.duration), 3)
      expect(iterations).toBe(3)
      run(['-hide_banner', '-loglevel', 'error', ...streamLoopOption(iterations).split(' '),
        '-i', input, '-c', 'copy', output])
      const result = probe(output)
      expect(Number(result.format.duration)).toBeGreaterThanOrEqual(3)
      expect(Number(result.format.duration)).toBeLessThan(3.2)
      expect(result.streams.map((stream: { codec_type: string }) => stream.codec_type))
        .toEqual(expect.arrayContaining(['video', 'audio']))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)
})
