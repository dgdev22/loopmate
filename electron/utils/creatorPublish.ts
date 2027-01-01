import path from 'node:path'
import { canUseCreatorTools } from '../../src/types/creator'
import type { CreatorResult, ProAccess } from '../../src/types/creator'
import { publishFilename, serializePublishMetadata, validatePublishDraft } from '../../src/lib/publishKit'
import type { PublishFormat, PublishMetadata } from '../../src/lib/publishKit'

interface Dependencies {
  getAccess: () => Promise<ProAccess>
  selectTarget: (filename: string, format: PublishFormat) => Promise<string | null>
  write: (destination: string, contents: string) => Promise<void>
}

/** Main-process boundary. Never accept a write path from the renderer. */
export function createCreatorPublishService(deps: Dependencies) {
  const prepare = async (draft: unknown): Promise<CreatorResult<PublishMetadata>> => {
    try {
      if (!canUseCreatorTools(await deps.getAccess())) return { ok: false, error: 'notEntitled' }
    } catch { return { ok: false, error: 'notEntitled' } }
    const checked = validatePublishDraft(draft)
    return checked.ok ? checked : { ok: false, error: 'invalidInput' }
  }

  return {
    prepare,
    export: async (draft: unknown, format: unknown): Promise<CreatorResult<string>> => {
      const checked = await prepare(draft)
      if (!checked.ok) return checked
      if (format !== 'txt' && format !== 'json') return { ok: false, error: 'invalidInput' }

      try {
        const destination = await deps.selectTarget(publishFilename(checked.value.title, format), format)
        if (!destination) return { ok: false, error: 'cancelled' }
        // If the license was revoked while the save dialog was open, do not write.
        if (!canUseCreatorTools(await deps.getAccess())) return { ok: false, error: 'notEntitled' }
        if (!path.isAbsolute(destination) || path.extname(destination).toLowerCase() !== '.' + format) {
          return { ok: false, error: 'invalidInput' }
        }
        await deps.write(destination, serializePublishMetadata(checked.value, format))
        return { ok: true, value: destination }
      } catch {
        return { ok: false, error: 'storageError' }
      }
    }
  }
}
