// Shared validation for IPC and renderer so stored values and displayed values agree.
export interface FileExtensions {
  image: string[]
  video: string[]
  audio: string[]
}

export type AudioQualityPreset = 'low' | 'medium' | 'high' | 'studio'

export function isAudioQualityPreset(value: unknown): value is AudioQualityPreset {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'studio'
}

export function normalizeFileExtensions(input: unknown): FileExtensions {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid file extensions')
  const raw = input as Record<string, unknown>
  const normalize = (items: unknown): string[] => {
    if (!Array.isArray(items) || items.length > 256 || !items.every(item => typeof item === 'string')) {
      throw new Error('Invalid file extensions')
    }
    const extensions = Array.from(new Set(items.map((item: string) => {
      const value = item.trim().toLowerCase()
      return value.startsWith('.') ? value : '.' + value
    }).filter(value => /^\.\w+$/.test(value))))
    if (extensions.length === 0) throw new Error('At least one extension is required for each file type')
    return extensions
  }
  return { image: normalize(raw.image), video: normalize(raw.video), audio: normalize(raw.audio) }
}
