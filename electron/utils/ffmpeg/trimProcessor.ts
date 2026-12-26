import ffmpeg, { type FfmpegCommand, type FfprobeData } from 'fluent-ffmpeg'
import fs from 'node:fs'
import path from 'node:path'
import { isExistingFile, safeRm, publishNewFile } from '../fsSafe.js'
import { getSafeOutputPath } from './videoProcessor.js'
import { isValidTrimRange } from '../../../src/lib/trimRange.js'

async function probeVideo(inputPath: string) {
  if (!isExistingFile(inputPath)) throw new Error('Video file not found')
  const metadata = await new Promise<FfprobeData>((resolve, reject) => {
    ffmpeg.ffprobe(inputPath, (error, data) => error ? reject(error) : resolve(data))
  })
  const video = metadata.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  // Prefer the actual video stream duration; some containers only provide format duration.
  const streamDuration = Number(video?.duration)
  const duration = streamDuration > 0 ? streamDuration : Number(metadata.format.duration)
  if (!video || !Number.isFinite(duration) || duration <= 0) throw new Error('No playable video stream found')
  return { duration, streamIndex: video.index }
}

export async function getTrimDuration(inputPath: string): Promise<number> {
  return (await probeVideo(inputPath)).duration
}

export async function trimVideo(inputPath: string, start: number, end: number, options: {
  signal?: AbortSignal
  onProgress?: (percent: number) => void
  onCommand?: (command: FfmpegCommand | null) => void
} = {}): Promise<string> {
  const { duration, streamIndex } = await probeVideo(inputPath)
  if (!isValidTrimRange(start, end, duration)) throw new Error('Invalid trim range')
  options.signal?.throwIfAborted()

  const input = path.parse(inputPath)
  const staging = await fs.promises.mkdtemp(path.join(input.dir, '.loopmate-trim-'))
  const temporary = path.join(staging, 'trim.mp4')
  try {
    options.signal?.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      // Re-encode instead of keyframe-only stream copying so the selected start is accurate.
      const command = ffmpeg(inputPath)
        .seekInput(start)
        .duration(end - start)
        .videoCodec('libx264')
        .audioCodec('aac')
        .videoFilters('pad=ceil(iw/2)*2:ceil(ih/2)*2')
        .outputOptions([`-map 0:${streamIndex}`, '-map 0:a:0?', '-pix_fmt yuv420p', '-preset veryfast', '-crf 20', '-movflags +faststart'])
        .on('progress', progress => {
          const seconds = progress.timemark?.split(':').reduce((total, part) => total * 60 + Number(part), 0)
          if (seconds !== undefined && Number.isFinite(seconds)) options.onProgress?.(Math.max(0, Math.min(99, Math.round(seconds / (end - start) * 100))))
        })
        .on('end', () => resolve())
        .on('error', reject)
      // A cancellation can arrive while fluent-ffmpeg is still preparing its subprocess.
      command.on('start', () => { if (options.signal?.aborted) command.kill('SIGKILL') })
      options.onCommand?.(command)
      command.save(temporary)
    })
    options.signal?.throwIfAborted()
    // Reject a no-frame output (e.g. a selection shorter than a frame at EOF).
    await probeVideo(temporary)
    options.signal?.throwIfAborted()
    const output = getSafeOutputPath(path.join(input.dir, `${input.name}_trimmed.mp4`))
    await publishNewFile(temporary, output)
    options.onProgress?.(100)
    return output
  } finally {
    options.onCommand?.(null)
    await safeRm(staging, { recursive: true })
  }
}
