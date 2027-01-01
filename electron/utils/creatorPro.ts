import { randomUUID } from 'node:crypto'
import {
  canUseCreatorTools, MAX_CREATOR_TRACKS, MAX_TEMPLATE_NAME, MAX_TEMPLATES
} from '../../src/types/creator'
import type {
  CreatorErrorCode, CreatorJobDraft, CreatorResult, CreatorTemplate, CreatorTemplateDraft, ProAccess
} from '../../src/types/creator'

/** A future commerce adapter must verify the entitlement with the Store, not the renderer. */
export interface CommerceProvider {
  getAccess(): Promise<'licensed' | 'free' | 'unavailable'>
}

export function createAccessResolver(options: {
  isPackaged: boolean
  isDevelopment: boolean
  isStoreBuild: boolean
  provider?: CommerceProvider
}): () => Promise<ProAccess> {
  return async () => {
    // A developer preview is never a production entitlement, even if env variables are supplied.
    if (!options.isPackaged && options.isDevelopment && !options.isStoreBuild) return 'preview'
    if (!options.provider) return 'unavailable'
    try {
      const access = await options.provider.getAccess()
      return access === 'licensed' || access === 'free' ? access : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }
}

class CreatorError extends Error {
  constructor(readonly code: CreatorErrorCode) {
    super(code)
  }
}
function invalid(): never {
  throw new CreatorError('invalidInput')
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}

function boundedNumber(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return invalid()
  return value
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid()
  return value
}

function stringPath(value: unknown, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > 4096 || value.includes('\0')
    || (!allowEmpty && !value.trim())) return invalid()
  return value
}

function parsePaths(value: unknown, allowEmpty: boolean): string[] {
  if (!Array.isArray(value) || value.length > MAX_CREATOR_TRACKS || (!allowEmpty && !value.length)) return invalid()
  return value.map(item => stringPath(item))
}

function parseDraft(value: unknown): CreatorTemplateDraft {
  const raw = object(value)
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.trim().length > MAX_TEMPLATE_NAME) return invalid()
  return {
    name: raw.name.trim(),
    imagePath: stringPath(raw.imagePath, true),
    audioPaths: parsePaths(raw.audioPaths, true),
    enablePadding: boolean(raw.enablePadding),
    paddingDuration: boundedNumber(raw.paddingDuration, 0, 60),
    enableFadeOut: boolean(raw.enableFadeOut),
    fadeOutDuration: boundedNumber(raw.fadeOutDuration, 0.5, 10)
  }
}

function parseId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 100) return invalid()
  return value
}

function parseRecords(value: unknown): CreatorTemplate[] {
  if (!Array.isArray(value) || value.length > MAX_TEMPLATES) throw new CreatorError('storageError')
  try {
    const records = value.map(item => {
      const raw = object(item)
      return {
        ...parseDraft(raw),
        id: parseId(raw.id),
        createdAt: boundedNumber(raw.createdAt, 0, Number.MAX_SAFE_INTEGER)
      }
    })
    if (new Set(records.map(item => item.id)).size !== records.length) throw new CreatorError('storageError')
    return records
  } catch {
    // Never overwrite corrupted records with an empty array.
    throw new CreatorError('storageError')
  }
}

interface Dependencies {
  getAccess: () => Promise<ProAccess>
  read: () => unknown
  write: (records: CreatorTemplate[]) => void
  // Must validate the extension, absolute path and file readability in the main process.
  validateFile: (path: string, kind: 'image' | 'audio') => string
  createId?: () => string
  now?: () => number
}

export function createCreatorService(deps: Dependencies) {
  async function authorized<T>(operation: () => T): Promise<CreatorResult<T>> {
    try {
      if (!canUseCreatorTools(await deps.getAccess())) throw new CreatorError('notEntitled')
      return { ok: true, value: operation() }
    } catch (error) {
      return { ok: false, error: error instanceof CreatorError ? error.code : 'storageError' }
    }
  }
  const read = () => parseRecords(deps.read())
  const find = (id: unknown) => {
    const record = read().find(item => item.id === parseId(id))
    if (!record) throw new CreatorError('notFound')
    return record
  }
  const validateFile = (filePath: string, kind: 'image' | 'audio') => {
    try {
      return deps.validateFile(filePath, kind)
    } catch {
      throw new CreatorError('missingFile')
    }
  }
  function validateSources(template: CreatorTemplateDraft): CreatorTemplateDraft {
    return {
      ...template,
      imagePath: template.imagePath ? validateFile(template.imagePath, 'image') : '',
      audioPaths: template.audioPaths.map(filePath => validateFile(filePath, 'audio'))
    }
  }

  return {
    list: () => authorized(read),
    save: (input: unknown) => authorized(() => {
      const draft = validateSources(parseDraft(input))
      const records = read()
      if (records.length >= MAX_TEMPLATES) throw new CreatorError('limitReached')
      if (records.some(item => item.name.toLowerCase() === draft.name.toLowerCase())) {
        throw new CreatorError('duplicateName')
      }
      const template: CreatorTemplate = {
        ...draft, id: (deps.createId ?? randomUUID)(), createdAt: (deps.now ?? Date.now)()
      }
      const updated = [template, ...records]
      deps.write(updated)
      return updated
    }),
    load: (id: unknown) => authorized(() => {
      const record = find(id)
      return { ...record, ...validateSources(record) }
    }),
    remove: (id: unknown) => authorized(() => {
      const key = parseId(id)
      const records = read()
      const updated = records.filter(item => item.id !== key)
      if (updated.length === records.length) throw new CreatorError('notFound')
      deps.write(updated)
      return updated
    }),
    prepareBatch: (id: unknown, selectedPaths: unknown, groupSize: unknown) => authorized(() => {
      const template = find(id)
      const size = boundedNumber(groupSize, 1, MAX_CREATOR_TRACKS)
      if (!Number.isInteger(size)) return invalid()
      // Existing playlist sources are not required for a new batch. Only the saved cover and
      // the newly selected tracks are used; check every source before returning any jobs.
      const imagePath = template.imagePath ? validateFile(template.imagePath, 'image') : ''
      const audioPaths = [...new Set(parsePaths(selectedPaths, false).map(filePath => validateFile(filePath, 'audio')))]
      const jobs: CreatorJobDraft[] = []
      for (let start = 0; start < audioPaths.length; start += size) {
        const tracks = audioPaths.slice(start, start + size)
        const first = tracks[0].split(/[/\\]/).pop() || template.name
        jobs.push({
          type: 'music-video',
          name: tracks.length === 1 ? first : `${template.name} • ${jobs.length + 1}`,
          params: {
            imagePath,
            audioPath: tracks,
            enablePadding: tracks.length > 1 && template.enablePadding,
            paddingDuration: template.paddingDuration,
            enableFadeOut: tracks.length > 1 && template.enableFadeOut,
            fadeOutDuration: template.fadeOutDuration
          }
        })
      }
      return jobs
    })
  }
}
