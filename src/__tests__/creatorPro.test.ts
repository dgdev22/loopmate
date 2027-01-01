import { describe, expect, it, jest } from '@jest/globals'
import { createAccessResolver, createCreatorService } from '../../electron/utils/creatorPro'
import { createQueuedJobs, restoreQueue, snapshotQueue } from '../lib/queueState'
import type { CreatorTemplateDraft, CreatorTemplate, ProAccess } from '../types/creator'

const draft: CreatorTemplateDraft = {
  name: ' Cafe ', imagePath: '/cover.png', audioPaths: ['/a.mp3', '/b.mp3', '/a.mp3'],
  enablePadding: true, paddingDuration: 3, enableFadeOut: true, fadeOutDuration: 2
}

function setup(initial: unknown = []) {
  let records = initial
  let access: ProAccess = 'preview'
  let index = 0
  const missing = new Set<string>()
  const write = jest.fn((updated: CreatorTemplate[]) => { records = updated })
  const service = createCreatorService({
    getAccess: async () => access,
    read: () => records, write,
    validateFile: (path, kind) => {
      if (missing.has(path) || !path.startsWith('/') ||
          !path.endsWith(kind === 'image' ? '.png' : '.mp3')) throw new Error('Invalid media')
      return path
    },
    createId: () => String(++index), now: () => 42
  })
  return { service, write, missing, setAccess: (value: ProAccess) => { access = value } }
}

describe('creator entitlement', () => {
  const dev = { isPackaged: false, isDevelopment: true, isStoreBuild: false }
  it('permits preview only in unpackaged non-Store development', async () => {
    expect(await createAccessResolver(dev)()).toBe('preview')
    for (const options of [{ ...dev, isPackaged: true }, { ...dev, isStoreBuild: true }, { ...dev, isDevelopment: false }]) {
      expect(await createAccessResolver(options)()).toBe('unavailable')
    }
  })
  it('uses the injected provider and fails closed on errors', async () => {
    for (const access of ['licensed', 'free', 'unavailable'] as const) {
      expect(await createAccessResolver({ ...dev, isPackaged: true, provider: {
        getAccess: async () => access
      } })()).toBe(access)
    }
    expect(await createAccessResolver({ ...dev, isPackaged: true, provider: {
      getAccess: async () => { throw new Error('offline') }
    } })()).toBe('unavailable')
  })
})

describe('creator template and batch service', () => {
  it('saves, lists, loads and deletes a template, preserving ordered duplicates', async () => {
    const { service } = setup()
    const record = { ...draft, name: 'Cafe', id: '1', createdAt: 42 }
    expect(await service.save(draft)).toEqual({ ok: true, value: [record] })
    expect(await service.list()).toEqual({ ok: true, value: [record] })
    expect(await service.load('1')).toEqual({ ok: true, value: record })
    expect(await service.remove('1')).toEqual({ ok: true, value: [] })
    expect(await service.load('1')).toEqual({ ok: false, error: 'notFound' })
  })
  it('rejects invalid data, duplicate names and unavailable media without writing', async () => {
    const { service, write, missing } = setup()
    for (const value of [null, { ...draft, name: '' }, { ...draft, audioPaths: Array(101).fill('/a.mp3') }, { ...draft, paddingDuration: Infinity }, { ...draft, enableFadeOut: 'false' }]) {
      expect(await service.save(value)).toEqual({ ok: false, error: 'invalidInput' })
    }
    missing.add('/a.mp3')
    expect(await service.save(draft)).toEqual({ ok: false, error: 'missingFile' })
    expect(write).not.toHaveBeenCalled()
    missing.clear()
    await service.save(draft)
    expect(await service.save({ ...draft, name: 'CAFE' })).toEqual({ ok: false, error: 'duplicateName' })
    expect(write).toHaveBeenCalledTimes(1)
  })
  it('rejects corrupted persisted records rather than silently overwriting them', async () => {
    const { service, write } = setup([{ invalid: true }])
    expect(await service.list()).toEqual({ ok: false, error: 'storageError' })
    expect(await service.save(draft)).toEqual({ ok: false, error: 'storageError' })
    expect(write).not.toHaveBeenCalled()
  })
  it('checks entitlement on each operation, including after revocation', async () => {
    const { service, setAccess, write } = setup()
    await service.save(draft)
    for (const access of ['free', 'unavailable'] as const) {
      setAccess(access)
      for (const result of [await service.list(), await service.save(draft), await service.load('1'),
        await service.remove('1'), await service.prepareBatch('1', ['/a.mp3'], 1)]) {
        expect(result).toEqual({ ok: false, error: 'notEntitled' })
      }
    }
    expect(write).toHaveBeenCalledTimes(1)
  })
  it('creates ordered groups, deduplicates selected files and keeps the final smaller group', async () => {
    const { service, missing } = setup()
    await service.save(draft)
    missing.add('/a.mp3') // Old template tracks need not exist for a new batch.
    expect(await service.load('1')).toEqual({ ok: false, error: 'missingFile' })
    const response = await service.prepareBatch('1', ['/c.mp3', '/d.mp3', '/c.mp3', '/e.mp3'], 2)
    expect(response.ok).toBe(true)
    if (!response.ok) throw new Error(response.error)
    expect(response.value.map(job => job.params.audioPath)).toEqual([['/c.mp3', '/d.mp3'], ['/e.mp3']])
    expect(response.value.map(job => job.params.enablePadding)).toEqual([true, false])
    expect(response.value.map(job => job.params.enableFadeOut)).toEqual([true, false])
    expect(response.value.every(job => job.params.imagePath === '/cover.png')).toBe(true)
    const queued = createQueuedJobs(response.value, (() => { let id = 0; return () => String(++id) })(), 42)
    expect(new Set(queued.map(job => job.id)).size).toBe(2)
    expect(queued.every(job => job.status === 'waiting' && job.createdAt === 42)).toBe(true)
    const running = [{ ...queued[0], status: 'processing' as const, progress: 70 }, queued[1]]
    expect(snapshotQueue(running)[0].progress).toBe(0)
    expect(restoreQueue(snapshotQueue(running)).map(job => job.status)).toEqual(['interrupted', 'waiting'])
    expect(running[0].progress).toBe(70)
  })
  it('rejects the whole batch before any work is queued if any path or group is invalid', async () => {
    const { service, missing } = setup()
    await service.save(draft)
    for (const size of [0, 1.1, -1, 101, NaN]) {
      expect(await service.prepareBatch('1', ['/b.mp3'], size)).toEqual({ ok: false, error: 'invalidInput' })
    }
    expect(await service.prepareBatch('1', [], 1)).toEqual({ ok: false, error: 'invalidInput' })
    missing.add('/bad.mp3')
    expect(await service.prepareBatch('1', ['/b.mp3', '/bad.mp3'], 1)).toEqual({ ok: false, error: 'missingFile' })
    missing.add('/cover.png')
    expect(await service.prepareBatch('1', ['/b.mp3'], 1)).toEqual({ ok: false, error: 'missingFile' })
  })
})
