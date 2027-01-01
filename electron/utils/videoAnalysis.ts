/**
 * Probe actual elementary streams before allowing lossless concatenation.
 * Main initializes the packaged FFprobe executable; importing this module
 * must not overwrite that path.
 */
import ffmpeg from 'fluent-ffmpeg'
import type { FfprobeStream } from 'fluent-ffmpeg'

export interface VideoSpec {
  width: number
  height: number
  videoCodec: string
  audioCodec: string
  audioSampleRate: number
  pixelFormat: string
  frameRate: number
  duration: number
  streamLayout: string
  videoSignature: string | null
  audioSignature: string | null
  audioChannels: number
}

export interface AnalysisResult {
  specs: VideoSpec[]
  allMatch: boolean
  targetSpec: VideoSpec | null
  requiresReencoding: boolean
  mismatches: string[]
}

export function parseFrameRate(input: string | undefined): number {
  if (!input) return 0
  const parts = input.split('/')
  if (parts.length > 2) return 0
  const numerator = Number(parts[0])
  const denominator = parts.length === 2 ? Number(parts[1]) : 1
  const rate = numerator / denominator
  return numerator > 0 && denominator > 0 && Number.isFinite(rate) ? rate : 0
}

/** Compare codec initialization data and timing, not just codec names. */
function signature(stream: FfprobeStream, fields: string[]): string | null {
  const hash: unknown = stream.extradata_hash
  if (typeof hash !== 'string' || !hash.startsWith('SHA256:') || !stream.time_base) return null
  return JSON.stringify([hash, stream.time_base, ...fields.map(field => {
    const value: unknown = stream[field]
    return typeof value === 'number' || typeof value === 'string' ? value : null
  })])
}

export async function analyzeVideoFile(videoPath: string): Promise<VideoSpec> {
  return new Promise<VideoSpec>((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, ['-show_data_hash', 'sha256'], (err, metadata) => {
      if (err) {
        reject(new Error(`Failed to analyze video file: ${err.message}`))
        return
      }
      const video = metadata.streams?.find(s => s.codec_type === 'video')
      const audio = metadata.streams?.find(s => s.codec_type === 'audio')
      if (!video) {
        reject(new Error('No video stream found in file'))
        return
      }
      resolve({
        width: video.width || 0,
        height: video.height || 0,
        videoCodec: video.codec_name || 'unknown',
        audioCodec: audio?.codec_name || 'none',
        audioSampleRate: Number(audio?.sample_rate) || 0,
        pixelFormat: video.pix_fmt || 'unknown',
        frameRate: parseFrameRate(video.r_frame_rate),
        duration: metadata.format?.duration || 0,
        streamLayout: metadata.streams.map(s => s.codec_type || 'unknown').join(','),
        videoSignature: signature(video, ['codec_name', 'profile', 'level', 'pix_fmt',
          'sample_aspect_ratio', 'field_order', 'color_range', 'color_space', 'color_transfer', 'color_primaries']),
        audioSignature: audio ? signature(audio, ['codec_name', 'profile', 'sample_rate', 'channels', 'channel_layout']) : null,
        audioChannels: audio?.channels || 0
      })
    })
  })
}

/** Be deliberately conservative: the app writes MP4, and unfamiliar or
 * multiple streams must take the compatibility path. For video-only clips
 * we still allow a verified matching H.264 video stream. */
function knownCopySpec(spec: VideoSpec): boolean {
  if (spec.videoCodec !== 'h264' || spec.videoSignature === null ||
      spec.width <= 0 || spec.height <= 0 || spec.frameRate <= 0 ||
      spec.pixelFormat === 'unknown') return false
  if (spec.streamLayout === 'video') return true
  return spec.streamLayout === 'video,audio' && spec.audioCodec === 'aac' &&
    spec.audioSignature !== null && spec.audioSampleRate > 0 && spec.audioChannels > 0
}

function compareSpecs(first: VideoSpec, next: VideoSpec): string[] {
  const mismatches: string[] = []
  if (first.width !== next.width || first.height !== next.height) {
    mismatches.push(`Resolution: ${first.width}x${first.height} vs ${next.width}x${next.height}`)
  }
  if (first.videoCodec !== next.videoCodec) mismatches.push('Video codec differs')
  if (first.audioCodec !== next.audioCodec) mismatches.push('Audio codec differs')
  if (first.audioSampleRate !== next.audioSampleRate) mismatches.push('Audio sample rate differs')
  if (first.frameRate !== next.frameRate) mismatches.push('Frame rate differs')
  if (first.pixelFormat !== next.pixelFormat) mismatches.push('Pixel format differs')
  if (first.streamLayout !== next.streamLayout) mismatches.push('Stream layout differs')
  if (first.audioChannels !== next.audioChannels) mismatches.push('Audio channel count differs')
  if (first.videoSignature !== next.videoSignature) mismatches.push('Video codec configuration or time base differs')
  if (first.audioSignature !== next.audioSignature) mismatches.push('Audio codec configuration or time base differs')
  return mismatches
}

export async function analyzeFileSpecs(videoPaths: string[]): Promise<AnalysisResult> {
  if (videoPaths.length === 0) throw new Error('No video files provided')
  const specs: VideoSpec[] = []
  for (const videoPath of videoPaths) {
    try {
      specs.push(await analyzeVideoFile(videoPath))
    } catch (error) {
      throw new Error(`Failed to analyze ${videoPath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const targetSpec = specs[0]
  const mismatches: string[] = []
  for (const [index, spec] of specs.entries()) {
    if (!knownCopySpec(spec)) mismatches.push(`File ${index + 1}: Stream-copy compatibility could not be verified`)
    if (index === 0) continue
    const differences = compareSpecs(targetSpec, spec)
    if (differences.length) mismatches.push(`File ${index + 1}: ${differences.join(', ')}`)
  }
  const allMatch = mismatches.length === 0
  return { specs, targetSpec, allMatch, requiresReencoding: !allMatch, mismatches }
}

/** Effects always require encoding even if the elementary streams match. */
export function canUseStreamCopy(result: AnalysisResult, hasEffects: boolean): boolean {
  return result.allMatch && !hasEffects
}

export function formatAnalysisResult(result: AnalysisResult): string {
  if (result.allMatch) return 'All video files have matching specifications. Stream copy mode can be used.'
  const target = result.targetSpec
  const spec = target
    ? `Target: ${target.width}x${target.height}, ${target.videoCodec}/${target.audioCodec}, ${target.audioSampleRate}Hz, ${target.frameRate.toFixed(2)}fps`
    : 'Target specification unavailable'
  return ['Video files have mismatched specifications. Re-encoding mode will be used.', spec,
    ...result.mismatches.map(m => `  - ${m}`)].join('\n')
}
