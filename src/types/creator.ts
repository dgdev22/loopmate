// Shared contract for the creator workflow. The renderer never decides entitlement.
export type ProAccess = 'preview' | 'licensed' | 'free' | 'unavailable'

export const MAX_TEMPLATES = 50
export const MAX_CREATOR_TRACKS = 100
export const MAX_TEMPLATE_NAME = 80
export const MAX_AUDIO_TARGET_SECONDS = 12 * 3600

export type CreatorAudioFormat = 'mp3' | 'm4a'
export function isCreatorAudioFormat(value: unknown): value is CreatorAudioFormat {
  return value === 'mp3' || value === 'm4a'
}

export interface CreatorAudioInput {
  audioPaths: string[]
  targetSeconds: number
  format: CreatorAudioFormat
}

export interface CreatorAudioJobDraft {
  type: 'creator-audio'
  name: string
  params: { audioPath: string[]; targetSeconds: number; outputFormat: CreatorAudioFormat }
}

export interface CreatorSettings {
  imagePath: string
  audioPaths: string[]
  enablePadding: boolean
  paddingDuration: number
  enableFadeOut: boolean
  fadeOutDuration: number
}

export interface CreatorTemplateDraft extends CreatorSettings {
  name: string
}

export interface CreatorTemplate extends CreatorTemplateDraft {
  id: string
  createdAt: number
}

export interface CreatorJobDraft {
  type: 'music-video'
  name: string
  params: {
    imagePath: string
    audioPath: string[]
    enablePadding: boolean
    paddingDuration: number
    enableFadeOut: boolean
    fadeOutDuration: number
  }
}

export type CreatorErrorCode =
  | 'notEntitled'
  | 'invalidInput'
  | 'missingFile'
  | 'duplicateName'
  | 'limitReached'
  | 'notFound'
  | 'storageError'
  | 'processingError'
  | 'cancelled'
  | 'busy'

export type CreatorResult<T> = { ok: true; value: T } | { ok: false; error: CreatorErrorCode }

export function canUseCreatorTools(access: ProAccess): boolean {
  return access === 'preview' || access === 'licensed'
}
