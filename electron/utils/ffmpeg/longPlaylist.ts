import ffmpeg, { type FfmpegCommand, type FfprobeData } from 'fluent-ffmpeg'
import fs from 'node:fs'
import path from 'node:path'
import { safeRm, isExistingFile, publishNewFile } from '../fsSafe.js'
import { writeBlackStill } from './stillImage.js'
import { getSafeOutputPath } from './videoProcessor.js'
import { formatTimestamp } from '../../../src/lib/timestampUtils.js'
import { isValidPlaylistTarget } from '../../../src/lib/playlistLength.js'

type Options = {
  audioPaths: string[]
  imagePath?: string
  targetSeconds: number
  paddingSeconds: number
  fadeSeconds: number
  bitrate: string
  sampleRate: string
  width: number
  height: number
  signal?: AbortSignal
  onProgress?: (progress: number) => void
  onCommand?: (command: FfmpegCommand | null) => void
}

function probe(file: string): Promise<FfprobeData> {
  return new Promise((resolve, reject) => ffmpeg.ffprobe(file, (error, data) => error ? reject(error) : resolve(data)))
}

function audioDuration(metadata: FfprobeData): number {
  const audio = metadata.streams.find(stream => stream.codec_type === 'audio')
  const streamDuration = Number(audio?.duration)
  const duration = streamDuration > 0 ? streamDuration : Number(metadata.format.duration)
  if (!audio || !Number.isFinite(duration) || duration <= 0) throw new Error('No playable audio stream')
  return duration
}

/** Keep long timestamps useful without storing an unbounded repeated track list. */
export function repeatedTimestamps(files: string[], durations: number[], gap: number, cycle: number, target: number): string {
  const entries: string[] = []
  let lastSecond = -1
  const add = (at: number, title: string) => {
    const second = Math.floor(at)
    if (second > lastSecond && at < target) {
      entries.push(`${formatTimestamp(at)} - ${title}`)
      lastSecond = second
    }
  }
  const names = files.map(file => path.parse(file).name.replace(/[\r\n]+/g, ' '))
  const cycles = Math.ceil(target / cycle)
  const maxEntries = 500
  if (cycles * files.length > maxEntries) {
    // For exceptionally long/short-track playlists, use evenly spaced cycle starts instead.
    const stride = Math.ceil(cycles / maxEntries)
    for (let i = 0; i < cycles; i += stride) add(i * cycle, `${names[0]} (#${i + 1})`)
  } else {
    for (let i = 0; i < cycles; i++) {
      let at = i * cycle
      durations.forEach((duration, track) => {
        add(at, names[track])
        at += duration + gap
      })
    }
  }
  return entries.join('\n')
}

/**
 * Build a single lossless playlist cycle, then repeat it while muxing an already
 * encoded one-second image segment. Only the audio needs encoding for the full export.
 */
export async function createLongPlaylist(options: Options): Promise<{ outputPath: string; timestamps: string }> {
  const { audioPaths, imagePath, targetSeconds, paddingSeconds, fadeSeconds, signal } = options
  if (!isValidPlaylistTarget(targetSeconds)) throw new Error('Invalid target duration')
  if (!Array.isArray(audioPaths) || audioPaths.length < 1 || audioPaths.length > 100 || !audioPaths.every(isExistingFile)) throw new Error('Invalid audio files')
  if (imagePath && !isExistingFile(imagePath)) throw new Error('Image not found')
  if (!Number.isFinite(paddingSeconds) || paddingSeconds < 0 || paddingSeconds > 10 || !Number.isFinite(fadeSeconds) || fadeSeconds < 0 || fadeSeconds > 5) throw new Error('Invalid audio effects')
  const gap = audioPaths.length > 1 ? paddingSeconds : 0
  const fade = audioPaths.length > 1 ? fadeSeconds : 0
  const input = path.parse(audioPaths[0])
  signal?.throwIfAborted()
  const staging = await fs.promises.mkdtemp(path.join(input.dir, '.loopmate-playlist-'))
  const durations: number[] = []
  let lastProgress = 0
  const report = (percent: number) => {
    lastProgress = Math.max(lastProgress, Math.max(0, Math.min(100, Math.round(percent))))
    options.onProgress?.(lastProgress)
  }
  const run = async (command: FfmpegCommand, output: string) => {
    signal?.throwIfAborted()
    try {
      await new Promise<void>((resolve, reject) => {
        command.on('end', () => resolve()).on('error', reject)
        command.on('start', () => { if (signal?.aborted) command.kill('SIGKILL') })
        options.onCommand?.(command)
        command.save(output)
      })
    } finally {
      options.onCommand?.(null)
    }
    signal?.throwIfAborted()
  }
  try {
    const concatLines: string[] = []
    for (const [index, file] of audioPaths.entries()) {
      signal?.throwIfAborted()
      const sourceDuration = audioDuration(await probe(file))
      const name = `track-${index}.flac`
      const normalized = path.join(staging, name)
      const filters = ['aresample=44100', 'aformat=sample_fmts=s16:channel_layouts=stereo', 'asetpts=PTS-STARTPTS']
      if (fade > 0) {
        const length = Math.min(fade, sourceDuration)
        filters.push(`afade=t=out:st=${sourceDuration - length}:d=${length}`)
      }
      await run(ffmpeg(file).outputOptions(['-map 0:a:0', '-vn', '-c:a flac']).audioFilters(filters), normalized)
      durations.push(audioDuration(await probe(normalized)))
      concatLines.push(`file '${name}'`)
      // Include the gap after the last song too: the first song follows on the next cycle.
      if (gap > 0) concatLines.push("file 'gap.flac'")
      report((index + 1) / audioPaths.length * 25)
    }
    if (gap > 0) {
      // A tiny PCM WAV avoids a dependency on fluent-ffmpeg's lavfi format detection.
      const bytes = Math.round(gap * 44100) * 4
      const wav = Buffer.alloc(44 + bytes)
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + bytes, 4); wav.write('WAVEfmt ', 8)
      wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22)
      wav.writeUInt32LE(44100, 24); wav.writeUInt32LE(176400, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34)
      wav.write('data', 36); wav.writeUInt32LE(bytes, 40)
      const silence = path.join(staging, 'gap.wav')
      await fs.promises.writeFile(silence, wav)
      await run(ffmpeg(silence).outputOptions(['-c:a flac', '-sample_fmt s16']), path.join(staging, 'gap.flac'))
    }
    const list = path.join(staging, 'cycle.txt')
    await fs.promises.writeFile(list, concatLines.join('\n') + '\n', 'utf8')
    const cycleFile = path.join(staging, 'cycle.flac')
    // The concat list contains generated filenames only, never user-supplied paths.
    await run(ffmpeg(list).inputOptions(['-f concat', '-safe 1']).outputOptions(['-map 0:a:0', '-c:a flac', '-sample_fmt s16']), cycleFile)
    const cycleDuration = audioDuration(await probe(cycleFile))
    if (cycleDuration < 1) throw new Error('Playlist cycle must be at least one second')
    const expectedCycle = durations.reduce((total, seconds) => total + seconds, 0) + gap * durations.length
    if (Math.abs(cycleDuration - expectedCycle) > 0.15) throw new Error(`Playlist cycle duration mismatch: expected \${expectedCycle}, actual \${cycleDuration}`)
    // The normalized tracks are no longer needed during the long export.
    await Promise.all(audioPaths.map((_, index) => safeRm(path.join(staging, `track-${index}.flac`))))
    await safeRm(path.join(staging, 'gap.flac'))
    await safeRm(path.join(staging, 'gap.wav'))
    report(30)

    const segmentFile = path.join(staging, 'background.mp4')
    const stillImage = imagePath || path.join(staging, 'black.ppm')
    if (!imagePath) writeBlackStill(stillImage)
    const background = ffmpeg(stillImage).inputOptions(['-loop 1']).videoFilters([
      `scale=${options.width}:${options.height}:force_original_aspect_ratio=decrease`,
      `pad=${options.width}:${options.height}:(ow-iw)/2:(oh-ih)/2:black`, 'setsar=1'
    ])
    await run(background.duration(1).outputOptions(['-an', '-r 1', '-c:v libx264', '-preset ultrafast', '-pix_fmt yuv420p', '-g 1']), segmentFile)
    report(35)

    const temporary = path.join(staging, 'output.mp4')
    const command = ffmpeg(segmentFile).inputOptions([`-stream_loop ${targetSeconds}`])
      .input(cycleFile).inputOptions([`-stream_loop ${Math.ceil(targetSeconds / cycleDuration)}`])
      .duration(targetSeconds)
      .outputOptions(['-map 0:v:0', '-map 1:a:0', '-c:v copy', '-c:a aac', `-b:a ${options.bitrate}`, `-ar ${options.sampleRate}`, '-movflags +faststart'])
      .on('progress', progress => {
        const seconds = progress.timemark?.split(':').reduce((total, part) => total * 60 + Number(part), 0)
        if (seconds !== undefined && Number.isFinite(seconds)) report(Math.min(99, 35 + 64 * seconds / targetSeconds))
      })
    await run(command, temporary)
    const metadata = await probe(temporary)
    const actual = audioDuration(metadata)
    const video = metadata.streams.find(stream => stream.codec_type === 'video')
    const videoDuration = Number(video?.duration)
    const totalDuration = Number(metadata.format.duration)
    if (!video || !Number.isFinite(videoDuration) || !Number.isFinite(totalDuration) ||
        Math.abs(videoDuration - targetSeconds) > 1.1 || Math.abs(actual - targetSeconds) > 0.15 ||
        Math.abs(totalDuration - targetSeconds) > 1.1) throw new Error('Export duration mismatch')
    signal?.throwIfAborted()
    const outputPath = getSafeOutputPath(path.join(input.dir, `${input.name}_playlist_${targetSeconds}s.mp4`))
    await publishNewFile(temporary, outputPath)
    report(100)
    return { outputPath, timestamps: repeatedTimestamps(audioPaths, durations, gap, cycleDuration, targetSeconds) }
  } finally {
    await safeRm(staging, { recursive: true })
  }
}
