import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { canUseCreatorTools, MAX_CREATOR_TRACKS, MAX_AUDIO_TARGET_SECONDS, isCreatorAudioFormat } from '../../src/types/creator'
import type { CreatorAudioInput, CreatorResult, ProAccess } from '../../src/types/creator'

const probe = promisify(execFile)

interface RenderOptions {
  ffmpegPath: string
  ffprobePath: string
  signal: AbortSignal
  onProgress?: (percent: number) => void
}

function assertActive(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Audio export cancelled')
}

/** No shell invocation, bounded diagnostics, and wait for the child to close on cancellation. */
function runFfmpeg(binary: string, args: string[], signal: AbortSignal, progress: (seconds: number) => void): Promise<void> {
  assertActive(signal)
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-n', ...args], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    })
    let failure: Error | undefined
    let stderr = ''
    let pending = ''
    const abort = () => { child.kill('SIGKILL') }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const seconds = Number(line.slice('out_time_us='.length)) / 1_000_000
          if (Number.isFinite(seconds) && seconds >= 0) progress(seconds)
        }
      }
      if (pending.length > 4096) pending = ''
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-8192) })
    child.once('error', error => { failure = error })
    child.once('close', code => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(new Error('Audio export cancelled'))
      else if (failure) reject(failure)
      else if (code !== 0) reject(new Error('FFmpeg audio export failed: ' + stderr))
      else resolve()
    })
  })
}

async function durationOf(file: string, opts: RenderOptions): Promise<number> {
  assertActive(opts.signal)
  const { stdout } = await probe(opts.ffprobePath, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file
  ], { timeout: 15000, maxBuffer: 64 * 1024, signal: opts.signal, windowsHide: true })
  const duration = Number(stdout.trim())
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('No playable audio')
  return duration
}

/**
 * Create one lossless, normalized cycle, then repeat it to the requested time.
 * Decode the sources once, do not expand the track list thousands of times, and
 * do not render any video. Only the final compressed export is published.
 */
export async function renderCreatorAudio(input: CreatorAudioInput, opts: RenderOptions): Promise<string> {
  assertActive(opts.signal)
  const target = input.targetSeconds
  const directory = path.dirname(input.audioPaths[0])
  const temp = await fs.mkdtemp(path.join(directory, '.loopmate-audio-'))
  try {
    const cycle = path.join(temp, 'cycle.flac')
    const output = path.join(temp, 'export.' + input.format)
    const filters = input.audioPaths.map((_, index) =>
      `[${index}:a:0]aresample=44100,aformat=sample_fmts=s16:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${index}]`)
    const labels = input.audioPaths.map((_, index) => `[a${index}]`).join('')
    const graph = [...filters, `${labels}concat=n=${input.audioPaths.length}:v=0:a=1[out]`].join(';')
    await runFfmpeg(opts.ffmpegPath, [
      ...input.audioPaths.flatMap(file => ['-i', file]),
      '-filter_complex', graph, '-map', '[out]', '-t', String(target),
      '-c:a', 'flac', '-compression_level', '3', cycle
    ], opts.signal, seconds => opts.onProgress?.(Math.min(25, seconds / target * 25)))
    const cycleDuration = await durationOf(cycle, opts)
    if (cycleDuration < 0.05) throw new Error('Audio cycle is too short to loop safely')
    opts.onProgress?.(25)
    await runFfmpeg(opts.ffmpegPath, [
      '-stream_loop', '-1', '-i', cycle, '-map', '0:a:0', '-t', String(target),
      '-c:a', input.format === 'mp3' ? 'libmp3lame' : 'aac',
      '-b:a', '192k', '-ar', '44100', '-ac', '2',
      ...(input.format === 'm4a' ? ['-movflags', '+faststart'] : []), output
    ], opts.signal, seconds => opts.onProgress?.(25 + Math.min(74, seconds / target * 74)))
    const actual = await durationOf(output, opts)
    // MP3/AAC framing/padding can differ by a small fraction of a second.
    if (Math.abs(actual - target) > 0.2) throw new Error('Audio export duration does not meet target')
    assertActive(opts.signal)
    const destination = path.join(directory, `LoopMate-BGM-${target}s-${randomUUID()}.${input.format}`)
    // Publish an already completed file without overwriting an existing file.
    // Same-directory temporary files let most local file systems hard-link the output.
    try {
      await fs.link(output, destination)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EEXIST') throw error
      assertActive(opts.signal)
      await fs.copyFile(output, destination, fs.constants.COPYFILE_EXCL)
    }
    if (opts.signal.aborted) {
      await fs.rm(destination, { force: true })
      assertActive(opts.signal)
    }
    opts.onProgress?.(100)
    return destination
  } finally {
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(() => {})
  }
}

interface AudioDependencies {
  getAccess: () => Promise<ProAccess>
  validateFile: (path: string) => string
  render: (input: CreatorAudioInput, signal: AbortSignal) => Promise<string>
}

export function createCreatorAudioService(deps: AudioDependencies) {
  return async (value: unknown, signal: AbortSignal): Promise<CreatorResult<string>> => {
    if (signal.aborted) return { ok: false, error: 'cancelled' }
    try {
      if (!canUseCreatorTools(await deps.getAccess())) return { ok: false, error: 'notEntitled' }
    } catch {
      return { ok: false, error: 'notEntitled' }
    }
    if (signal.aborted) return { ok: false, error: 'cancelled' }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'invalidInput' }
    const raw = value as Record<string, unknown>
    if (!Array.isArray(raw.audioPaths) || raw.audioPaths.length < 1 || raw.audioPaths.length > MAX_CREATOR_TRACKS
      || !raw.audioPaths.every(p => typeof p === 'string' && p.length > 0 && p.length <= 4096 && !p.includes('\0'))
      || typeof raw.targetSeconds !== 'number' || !Number.isInteger(raw.targetSeconds)
      || raw.targetSeconds < 1 || raw.targetSeconds > MAX_AUDIO_TARGET_SECONDS
      || !isCreatorAudioFormat(raw.format)) return { ok: false, error: 'invalidInput' }
    let audioPaths: string[]
    try {
      // Preserve intentionally repeated tracks and the order chosen by the user.
      audioPaths = raw.audioPaths.map(p => deps.validateFile(p))
    } catch {
      return { ok: false, error: 'missingFile' }
    }
    if (signal.aborted) return { ok: false, error: 'cancelled' }
    try {
      const output = await deps.render({ audioPaths, targetSeconds: raw.targetSeconds, format: raw.format }, signal)
      return { ok: true, value: output }
    } catch {
      return { ok: false, error: signal.aborted ? 'cancelled' : 'processingError' }
    }
  }
}
