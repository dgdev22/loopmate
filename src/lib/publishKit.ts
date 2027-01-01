/** Shared validation and serialization for a local YouTube publishing draft. */
export const MAX_PUBLISH_TITLE = 100
export const MAX_PUBLISH_DESCRIPTION_BYTES = 5000
export const MAX_PUBLISH_TAGS = 500

export type PublishPrivacy = 'private' | 'unlisted' | 'public'
export type PublishFormat = 'txt' | 'json'

export interface PublishDraft {
  title: string
  description: string
  chapters: string
  tags: string
  privacyStatus: PublishPrivacy
}

export interface PublishVideo {
  name: string
  outputFile: string
  timestampText?: string
}

export interface PublishMetadata {
  schemaVersion: 1
  title: string
  /** Ready to paste into the description field (includes optional chapters). */
  description: string
  chapters: string
  tags: string[]
  privacyStatus: PublishPrivacy
}

export type PublishIssue = 'title' | 'description' | 'tags' | 'privacy'
export type PublishValidation = { ok: true; value: PublishMetadata } | { ok: false; issue: PublishIssue }

const unicodeLength = (text: string) => Array.from(text).length
const controlCharacter = (character: string): boolean => {
  const code = character.charCodeAt(0)
  return code < 32 || code === 127
}
const forbidden = (value: string): boolean => Array.from(value).some(character =>
  character === '<' || character === '>' ||
  (controlCharacter(character) && character !== '\n' && character !== '\r' && character !== '\t'))
const sanitizeTitle = (value: string): string => Array.from(value, character =>
  controlCharacter(character) || character === '<' || character === '>' ? ' ' : character).join('')
const normalizeLines = (value: string) => value.replace(/\r\n?/g, '\n').trim()
export const utf8Length = (value: string) => new TextEncoder().encode(value).length

export function combinePublishDescription(description: string, chapters: string): string {
  return [normalizeLines(description), normalizeLines(chapters)].filter(Boolean).join('\n\n')
}

export function validatePublishDraft(input: unknown): PublishValidation {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, issue: 'title' }
  const draft = input as Record<string, unknown>
  if (typeof draft.title !== 'string' || !draft.title.trim() || draft.title.length > 400 ||
    unicodeLength(draft.title.trim()) > MAX_PUBLISH_TITLE || forbidden(draft.title) || /[\r\n\t]/.test(draft.title)) {
    return { ok: false, issue: 'title' }
  }
  if (typeof draft.description !== 'string' || typeof draft.chapters !== 'string'
    || draft.description.length > MAX_PUBLISH_DESCRIPTION_BYTES || draft.chapters.length > MAX_PUBLISH_DESCRIPTION_BYTES
    || forbidden(draft.description) || forbidden(draft.chapters)) return { ok: false, issue: 'description' }
  const description = combinePublishDescription(draft.description, draft.chapters)
  if (utf8Length(description) > MAX_PUBLISH_DESCRIPTION_BYTES) return { ok: false, issue: 'description' }

  if (typeof draft.tags !== 'string' || draft.tags.length > 4096 || forbidden(draft.tags)
    || /[\r\n\t]/.test(draft.tags)) return { ok: false, issue: 'tags' }
  const tags: string[] = []
  const seen = new Set<string>()
  for (const tag of draft.tags.split(',').map(value => value.trim()).filter(Boolean)) {
    if (unicodeLength(tag) > 100) return { ok: false, issue: 'tags' }
    const key = tag.toLowerCase()
    if (!seen.has(key)) { tags.push(tag); seen.add(key) }
  }
  const countedTags = tags.map(tag => /\s/.test(tag) ? '"' + tag + '"' : tag).join(' ')
  if (unicodeLength(countedTags) > MAX_PUBLISH_TAGS) return { ok: false, issue: 'tags' }

  if (draft.privacyStatus !== 'private' && draft.privacyStatus !== 'unlisted' && draft.privacyStatus !== 'public') {
    return { ok: false, issue: 'privacy' }
  }

  return { ok: true, value: {
    schemaVersion: 1,
    title: draft.title.trim(), description,
    chapters: normalizeLines(draft.chapters), tags, privacyStatus: draft.privacyStatus
  } }
}

/**
 * A warning, not a destructive filter. A creator may still want informal time
 * markers. If the video duration is unknown the final gap cannot be checked.
 */
export function chaptersNeedReview(chapters: string, videoDuration?: number): boolean {
  const lines = normalizeLines(chapters).split('\n').map(line => line.trim()).filter(Boolean)
  if (lines.length === 0) return false
  if (lines.length < 3) return true
  let previous = -10
  for (const line of lines) {
    const match = /^(\d{1,5}):([0-5]\d)(?::([0-5]\d))?\s+(.+)$/.exec(line)
    if (!match || !match[4].replace(/^[-–—]\s*/, '').trim()) return true
    const start = match[3] !== undefined
      ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
      : Number(match[1]) * 60 + Number(match[2])
    if ((previous === -10 && start !== 0) || start - previous < 10) return true
    previous = start
  }
  return typeof videoDuration === 'number' && Number.isFinite(videoDuration) && videoDuration > 0
    ? videoDuration - previous < 10 : false
}

export function initialPublishDraft(video: PublishVideo): PublishDraft {
  const rawTitle = sanitizeTitle((video.name.trim() || video.outputFile.split(/[/\\]/).pop() || '')
    .replace(/\.[a-zA-Z0-9]{2,5}$/, '')).trim()
  return {
    title: Array.from(rawTitle).slice(0, MAX_PUBLISH_TITLE).join(''),
    description: '', chapters: video.timestampText ?? '', tags: '', privacyStatus: 'private'
  }
}

export function serializePublishMetadata(value: PublishMetadata, format: PublishFormat): string {
  if (format === 'json') return JSON.stringify(value, null, 2) + '\n'
  // Stable plain-text field labels also make the file useful to a script.
  return `title: ${value.title}\nprivacyStatus: ${value.privacyStatus}\ntags: ${value.tags.join(', ')}\n\ndescription:\n${value.description}\n`
}

/** Avoid slashes, control characters, reserved Windows names and excessive lengths. */
export function publishFilename(title: string, format: PublishFormat): string {
  const safeTitle = Array.from(title, character =>
    controlCharacter(character) || /[<>:"/\\|?*]/.test(character) ? '_' : character).join('')
  const stem = Array.from(safeTitle.trim()).slice(0, 48)
    .join('').replace(/[. ]+$/, '') || 'video'
  return 'LoopMate-' + stem + '-youtube.' + format
}
