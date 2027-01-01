import { describe, expect, it, jest } from '@jest/globals'
import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'
import {
  chaptersNeedReview, initialPublishDraft, publishFilename,
  serializePublishMetadata, validatePublishDraft
} from '../lib/publishKit'
import type { PublishDraft, PublishFormat } from '../lib/publishKit'
import type { ProAccess } from '../types/creator'
import { createCreatorPublishService } from '../../electron/utils/creatorPublish'

const draft: PublishDraft = {
  title: ' Cafe morning ', description: ' Relaxing BGM ', chapters: '00:00 Intro\n00:10 Track 2\n00:20 Track 3',
  tags: 'cafe, Cafe, instrumental music, , ', privacyStatus: 'private'
}

describe('publishing draft', () => {
  it('defaults to private and preserves an existing chapter list', () => {
    expect(initialPublishDraft({ name: 'Cafe.mp4', outputFile: '/private/Cafe.mp4', timestampText: '00:00 Intro' }))
      .toEqual({ title: 'Cafe', description: '', chapters: '00:00 Intro', tags: '', privacyStatus: 'private' })
    const result = initialPublishDraft({ name: ' ', outputFile: 'C:\\Music\\Cafe.mp4' })
    expect(result.title).toBe('Cafe')
    expect(result.chapters).toBe('')
    expect(initialPublishDraft({ name: '<Cafe>\n' + 'a'.repeat(120), outputFile: '/out.mp4' }).title.length).toBe(100)
  })
  it('normalizes text and deduplicates tags without exporting the media path', () => {
    const result = validatePublishDraft({ ...draft, chapters: draft.chapters.replace(/\n/g, '\r\n') })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unexpected invalid draft')
    expect(result.value).toEqual({
      schemaVersion: 1, title: 'Cafe morning', description: 'Relaxing BGM\n\n' + draft.chapters,
      chapters: draft.chapters, tags: ['cafe', 'instrumental music'], privacyStatus: 'private'
    })
    expect(JSON.parse(serializePublishMetadata(result.value, 'json'))).toEqual(result.value)
    expect(serializePublishMetadata(result.value, 'txt')).toContain('privacyStatus: private')
    expect(publishFilename('../A:B?', 'json')).not.toMatch(/[/\\:]/)
    expect(publishFilename('../A:B?', 'json')).toMatch(/^LoopMate-.*-youtube\.json$/)
    expect(publishFilename('...', 'txt')).toBe('LoopMate-video-youtube.txt')
    expect(publishFilename('a'.repeat(100), 'txt')).toBe('LoopMate-' + 'a'.repeat(48) + '-youtube.txt')
  })
  it('enforces title character boundaries and rejects malformed IPC payloads', () => {
    const base = { ...draft, chapters: '', description: '' }
    expect(validatePublishDraft({ ...base, title: '😀'.repeat(100) }).ok).toBe(true)
    for (const input of [null, [], 42, {}, { ...base, title: '' }, { ...base, title: 'a'.repeat(101) },
      { ...base, title: 'a'.repeat(401) }, { ...base, title: 'test<title' }, { ...base, title: 'abc\nfoo' },
      { ...base, title: 'abc\u0000' }]) {
      expect(validatePublishDraft(input)).toEqual({ ok: false, issue: 'title' })
    }
  })
  it('enforces UTF-8 byte and tag limits, including chapter delimiters', () => {
    const base = { ...draft, chapters: '', description: '' }
    expect(validatePublishDraft({ ...base, description: '한'.repeat(1666) }).ok).toBe(true)
    for (const input of [{ ...base, description: undefined }, { ...base, chapters: null },
      { ...base, description: '한'.repeat(1667) }, { ...base, description: 'a'.repeat(5001) },
      { ...base, chapters: 'a'.repeat(5001) }, { ...base, chapters: '<bad>' },
      { ...base, description: 'a'.repeat(4999), chapters: 'b' }]) {
      expect(validatePublishDraft(input)).toEqual({ ok: false, issue: 'description' })
    }
    for (const tags of [null, 'a'.repeat(4097), 'ab\ncd', 'bad>', 'a'.repeat(101),
      Array.from({ length: 6 }, (_, i) => String(i) + 'x'.repeat(98)).join(',')]) {
      expect(validatePublishDraft({ ...base, tags })).toEqual({ ok: false, issue: 'tags' })
    }
    for (const privacyStatus of ['private', 'unlisted', 'public']) {
      expect(validatePublishDraft({ ...base, privacyStatus }).ok).toBe(true)
    }
    expect(validatePublishDraft({ ...base, privacyStatus: 'other' })).toEqual({ ok: false, issue: 'privacy' })
  })
  it('warns about incomplete or nonascending chapters and the final gap', () => {
    expect(chaptersNeedReview('', 30)).toBe(false)
    expect(chaptersNeedReview(draft.chapters, 30)).toBe(false)
    expect(chaptersNeedReview(draft.chapters, 29)).toBe(true)
    expect(chaptersNeedReview(draft.chapters)).toBe(false)
    expect(chaptersNeedReview('00:00 Intro\n00:10 Next', 60)).toBe(true)
    expect(chaptersNeedReview('00:00 Intro\n00:20 Next\n00:10 End', 60)).toBe(true)
    expect(chaptersNeedReview('00:01 Intro\n00:20 Next\n00:40 End', 60)).toBe(true)
    expect(chaptersNeedReview('00:00 Intro\n00:09 Next\n00:20 End', 60)).toBe(true)
    expect(chaptersNeedReview('00:00 Intro\n00:65 Next\n02:00 End')).toBe(true)
    expect(chaptersNeedReview('00:00 Intro\n00:20 -\n00:40 End')).toBe(true)
    expect(chaptersNeedReview('00:00 - Intro\n01:00:00 - Track 2\n01:00:10 - Track 3', 3620)).toBe(false)
  })
})

describe('main process publishing boundary', () => {
  function fixture() {
    const getAccess = jest.fn<() => Promise<ProAccess>>().mockResolvedValue('preview')
    const target = path.resolve('test-publish.json')
    const selectTarget = jest.fn<(filename: string, format: PublishFormat) => Promise<string | null>>().mockResolvedValue(target)
    const write = jest.fn<(destination: string, contents: string) => Promise<void>>().mockResolvedValue(undefined)
    return { getAccess, target, selectTarget, write, service: createCreatorPublishService({ getAccess, selectTarget, write }) }
  }
  it('denies unavailable users and malformed input before a dialog or write', async () => {
    const f = fixture()
    f.getAccess.mockResolvedValueOnce('unavailable')
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'notEntitled' })
    f.getAccess.mockRejectedValueOnce(new Error('offline'))
    expect(await f.service.prepare(draft)).toEqual({ ok: false, error: 'notEntitled' })
    expect(await f.service.export({ ...draft, title: '' }, 'json')).toEqual({ ok: false, error: 'invalidInput' })
    expect(await f.service.export(draft, 'exe')).toEqual({ ok: false, error: 'invalidInput' })
    expect(f.selectTarget).not.toHaveBeenCalled()
    expect(f.write).not.toHaveBeenCalled()
  })
  it('prepares without writing, and writes only validated metadata to the selected destination', async () => {
    const f = fixture()
    expect(await f.service.prepare(draft)).toMatchObject({ ok: true, value: { title: 'Cafe morning' } })
    expect(f.write).not.toHaveBeenCalled()
    expect(await f.service.export(draft, 'json')).toEqual({ ok: true, value: f.target })
    expect(f.selectTarget).toHaveBeenCalledWith('LoopMate-Cafe morning-youtube.json', 'json')
    expect(f.write).toHaveBeenCalledTimes(1)
    expect(JSON.parse(f.write.mock.calls[0][1])).toMatchObject({ title: 'Cafe morning', privacyStatus: 'private' })
  })
  it('never writes on cancellation, unexpected extension, relative paths, or access revocation', async () => {
    const f = fixture()
    f.selectTarget.mockResolvedValueOnce(null)
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'cancelled' })
    f.selectTarget.mockResolvedValueOnce(path.resolve('unsafe.exe'))
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'invalidInput' })
    f.selectTarget.mockResolvedValueOnce('relative.json')
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'invalidInput' })
    f.getAccess.mockResolvedValueOnce('preview').mockResolvedValueOnce('unavailable')
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'notEntitled' })
    expect(f.write).not.toHaveBeenCalled()
  })
  it('reports a storage failure without returning private error details', async () => {
    const f = fixture()
    f.write.mockRejectedValueOnce(new Error('private path'))
    expect(await f.service.export(draft, 'json')).toEqual({ ok: false, error: 'storageError' })
  })
  it('writes UTF-8 TXT and JSON fixtures to a real temporary folder', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'loopmate-publish-'))
    try {
      const service = createCreatorPublishService({
        getAccess: async () => 'licensed',
        selectTarget: async filename => path.join(folder, filename),
        write: (destination, contents) => fs.writeFile(destination, contents, 'utf8')
      })
      for (const format of ['txt', 'json'] as const) {
        const result = await service.export({ ...draft, title: '카페 음악', description: '카페 BGM' }, format)
        expect(result.ok).toBe(true)
        if (!result.ok) throw new Error(result.error)
        const content = await fs.readFile(result.value, 'utf8')
        expect(content).toContain('카페 음악')
        expect(content).toContain('카페 BGM')
        expect(content).not.toContain(folder)
        expect(content).toContain('00:00 Intro')
      }
    } finally { await fs.rm(folder, { recursive: true, force: true }) }
  })
})
