import { test, expect, type Page } from '@playwright/test'
import type { Job } from '../src/types'
import type { PublishDraft, PublishFormat } from '../src/lib/publishKit'
import type { CreatorAudioInput, CreatorTemplate, CreatorTemplateDraft, CreatorJobDraft } from '../src/types/creator'

interface MockState {
  started: string[][]
  audioStarted: CreatorAudioInput[]
  opened: string[]
  copied: string[]
  publishExports: { draft: PublishDraft; format: PublishFormat }[]
  publishMode: 'success' | 'cancelled' | 'notEntitled' | 'storageError'
  cancelled: number
  queue: Job[]
  finish: (() => void) | null
}

async function setup(page: Page, access: 'preview' | 'unavailable', initialQueue: Job[] = []) {
  await page.addInitScript(({ access, initialQueue }) => {
    const state: MockState = { started: [], audioStarted: [], opened: [], copied: [], publishExports: [], publishMode: 'success', cancelled: 0, queue: initialQueue, finish: null }
    let templates: CreatorTemplate[] = []
    const ok = <T,>(value: T) => ({ ok: true as const, value })
    const files = ['/a.mp3', '/b.mp3', '/c.mp3']
    Object.defineProperty(window, 'creatorTest', { value: state })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => { state.copied.push(value) } }
    })
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getLanguage: async () => ({ language: 'en' }),
        getQueue: async () => ({ queue: state.queue }),
        saveQueue: async ({ queue }: { queue: Job[] }) => { state.queue = queue; return { success: true } },
        getCreatorAccess: async () => access,
        prepareCreatorPublish: async (draft: PublishDraft) => {
          if (access !== 'preview') return { ok: false, error: 'notEntitled' }
          return ok({ schemaVersion: 1, title: draft.title.trim(),
            description: [draft.description.trim(), draft.chapters.trim()].filter(Boolean).join('\n\n'),
            chapters: draft.chapters, tags: draft.tags.split(',').map(tag => tag.trim()).filter(Boolean),
            privacyStatus: draft.privacyStatus })
        },
        exportCreatorPublish: async (draft: PublishDraft, format: PublishFormat) => {
          if (access !== 'preview') return { ok: false, error: 'notEntitled' }
          if (state.publishMode !== 'success') return { ok: false, error: state.publishMode }
          state.publishExports.push({ draft, format })
          return ok('/export/LoopMate-youtube.' + format)
        },
        renderCreatorAudio: async (input: CreatorAudioInput) => {
          state.audioStarted.push(input)
          return access === 'preview' ? ok('/cafe-bgm.' + input.format) : { ok: false, error: 'notEntitled' }
        },
        listCreatorTemplates: async () => ok(templates),
        saveCreatorTemplate: async (draft: CreatorTemplateDraft) => {
          templates = [{ ...draft, name: draft.name.trim(), id: 'template-1', createdAt: 1 }, ...templates]
          return ok(templates)
        },
        loadCreatorTemplate: async (id: string) => ok(templates.find(item => item.id === id)),
        removeCreatorTemplate: async (id: string) => {
          templates = templates.filter(item => item.id !== id)
          return ok(templates)
        },
        openFileDialog: async () => files,
        openFile: async (path: string) => { state.opened.push(path) },
        prepareCreatorBatch: async (id: string, selected: string[], size: number) => {
          const template = templates.find(item => item.id === id)!
          const jobs: CreatorJobDraft[] = []
          for (let i = 0; i < selected.length; i += size) {
            const tracks = selected.slice(i, i + size)
            jobs.push({ type: 'music-video', name: 'Batch ' + (jobs.length + 1), params: {
              imagePath: template.imagePath, audioPath: tracks, enablePadding: false,
              paddingDuration: template.paddingDuration, enableFadeOut: false,
              fadeOutDuration: template.fadeOutDuration
            } })
          }
          return ok(jobs)
        },
        createFromImage: async ({ audioPath }: { audioPath: string[] }) => {
          state.started.push(audioPath)
          if (state.started.length === 1) await new Promise<void>(resolve => { state.finish = resolve })
          return '/output-' + state.started.length + '.mp4'
        },
        cancelCurrentJob: async () => { state.cancelled++; return { success: true } },
        getVideoDuration: async () => 180
      }
    })
  }, { access, initialQueue })
  await page.goto('/')
  await expect(page.getByTestId('app-title')).toBeVisible()
}

test('free users retain the basic workflow with Pro unavailable', async ({ page }) => {
  await setup(page, 'unavailable', [{
    id: 'completed-free-job', type: 'music-video', name: 'Completed video', status: 'completed',
    progress: 100, params: { audioPath: ['/a.mp3'] }, result: '/output.mp4', createdAt: 1,
    timestampText: '00:00 Intro\n00:10 Track 2\n00:20 Track 3'
  }])
  await page.getByTestId('creator-toggle').click()
  await expect(page.getByTestId('creator-locked')).toBeVisible()
  await expect(page.getByTestId('creator-save')).toHaveCount(0)
  await expect(page.getByTestId('creator-audio-queue')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Copy to Clipboard' })).toBeVisible()
  await page.getByTestId('publish-open').click()
  await expect(page.getByTestId('publish-locked')).toBeVisible()
  await expect(page.getByTestId('publish-save-json')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('publish-dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Extend this video' }).click()
  await expect(page.getByTestId('tab-loop')).toBeVisible()
  await page.getByTestId('loop-preset-10h').click()
  await expect(page.getByTestId('loop-iterations')).toHaveValue('200')
  await page.getByTestId('menu-image-music').click()
  await expect(page.getByTestId('tab-image-music')).toBeVisible()
})

test('preview saves a template, groups audio into jobs and safely handles cancellation', async ({ page }) => {
  await setup(page, 'preview')
  await page.getByTestId('creator-toggle').click()
  await page.getByTestId('creator-name').fill('Cafe music')
  await page.getByTestId('creator-save').click()
  await expect(page.getByTestId('creator-select')).toHaveValue('template-1')
  await page.getByTestId('creator-pick-tracks').click()
  await expect(page.getByTestId('creator-batch-preview')).toContainText('c.mp3')
  await page.getByTestId('creator-group-size').fill('2')
  await page.getByTestId('creator-queue').click()
  const cards = page.getByTestId('queue-job')
  await expect(cards).toHaveCount(2)
  const ids = await cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-job-id')))
  expect(new Set(ids).size).toBe(2)
  await expect.poll(() => page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.started.length)).toBe(1)
  await expect(cards.filter({ hasText: 'Batch 1' })).toHaveAttribute('data-status', 'processing')
  await cards.filter({ hasText: 'Batch 1' }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(cards.filter({ hasText: 'Batch 1' })).toHaveAttribute('data-status', 'cancelled')
  await expect.poll(() => page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.cancelled)).toBe(1)
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.started)).toEqual([['/a.mp3', '/b.mp3']])
  // A canceled FFmpeg operation may not settle until cleanup has finished.
  await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.finish?.())
  await expect(cards.filter({ hasText: 'Batch 2' })).toHaveAttribute('data-status', 'completed')
  await expect(cards.filter({ hasText: 'Batch 1' })).toHaveAttribute('data-status', 'cancelled')
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.started)).toEqual([['/a.mp3', '/b.mp3'], ['/c.mp3']])
  await expect.poll(() => page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.queue.map(job => job.status))).toEqual(['cancelled', 'completed'])
})

test('an interrupted job is not automatically restarted and can be resumed', async ({ page }) => {
  await setup(page, 'unavailable', [{
    id: 'old-job', type: 'music-video', name: 'Old job', status: 'processing', progress: 52,
    params: { audioPath: ['/a.mp3'], imagePath: '' }, createdAt: 1
  }])
  const card = page.getByTestId('queue-job')
  await expect(card).toHaveAttribute('data-status', 'interrupted')
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.started.length)).toBe(0)
  await card.getByTestId('resume-job').click()
  await expect(card).toHaveAttribute('data-status', 'processing')
  await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.finish?.())
  await expect(card).toHaveAttribute('data-status', 'completed')
})

test('preview queues audio-only export with a custom duration and format', async ({ page }) => {
  await setup(page, 'preview')
  await page.getByTestId('creator-toggle').click()
  await expect(page.getByTestId('creator-audio-queue')).toBeDisabled()
  await page.getByText('Add Music', { exact: true }).click()
  await expect(page.getByTestId('creator-audio-queue')).toBeEnabled()
  await page.getByTestId('creator-audio-600m').click()
  await expect(page.getByTestId('creator-audio-minutes')).toHaveValue('600')
  await page.getByTestId('creator-audio-minutes').fill('721')
  await expect(page.getByTestId('creator-audio-queue')).toBeDisabled()
  await page.getByTestId('creator-audio-minutes').fill('75')
  await page.getByTestId('creator-audio-format').selectOption('m4a')
  await page.getByTestId('creator-audio-queue').click()
  const card = page.getByTestId('queue-job')
  await expect(card).toHaveAttribute('data-status', 'completed')
  await expect(card).toContainText('cafe-bgm.m4a')
  await expect(card.getByRole('button', { name: 'Extend this video' })).toHaveCount(0)
  await expect(card.getByTestId('publish-open')).toHaveCount(0)
  await card.getByTestId('creator-open-audio').click()
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.opened)).toEqual(['/cafe-bgm.m4a'])
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.audioStarted))
    .toEqual([{ audioPaths: ['/a.mp3', '/b.mp3', '/c.mp3'], targetSeconds: 4500, format: 'm4a' }])
  const saved = await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.queue)
  expect(saved[0]).toMatchObject({ type: 'creator-audio', status: 'completed' })
})

test('publishing kit validates the draft, preserves chapters, and exports text and JSON', async ({ page }) => {
  const chapters = '00:00 Intro\n00:10 Track 2\n00:20 Track 3'
  await setup(page, 'preview', [{
    id: 'completed-pro-job', type: 'video-concat', name: 'Completed video.mp4', status: 'completed',
    progress: 100, params: { videoPath: ['/a.mp4', '/b.mp4'] }, result: '/output.mp4', createdAt: 1,
    timestampText: chapters
  }])
  await page.getByTestId('publish-open').click()
  await expect(page.getByTestId('publish-dialog')).toBeVisible()
  await expect(page.getByTestId('publish-title')).toHaveValue('Completed video')
  await expect(page.getByTestId('publish-chapters')).toHaveValue(chapters)
  await expect(page.getByTestId('publish-privacy')).toHaveValue('private')
  await page.getByTestId('publish-title').fill('x'.repeat(101))
  await expect(page.getByTestId('publish-save-json')).toBeDisabled()
  await page.getByTestId('publish-title').fill('Cafe music')
  await page.getByTestId('publish-description').fill('한'.repeat(1667))
  await expect(page.getByTestId('publish-save-json')).toBeDisabled()
  await page.getByTestId('publish-description').fill('Rest and relax.')
  await page.getByTestId('publish-chapters').fill('00:00 Intro\n00:10 Track 2')
  await expect(page.getByTestId('publish-chapter-warning')).toBeVisible()
  await page.getByTestId('publish-chapters').fill(chapters)
  await expect(page.getByTestId('publish-chapter-warning')).toHaveCount(0)
  await page.getByTestId('publish-tags').fill('cafe, instrumental')
  await page.getByTestId('publish-privacy').selectOption('unlisted')
  await page.getByTestId('publish-copy-title').click()
  await expect(page.getByTestId('publish-status')).toContainText('Copied to clipboard')
  await page.getByTestId('publish-copy-description').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.copied))
    .toEqual(['Cafe music', 'Rest and relax.\n\n' + chapters])
  await page.getByTestId('publish-save-json').click()
  await expect(page.getByTestId('publish-status')).toContainText('LoopMate-youtube.json')
  await page.getByTestId('publish-save-txt').click()
  await expect(page.getByTestId('publish-status')).toContainText('LoopMate-youtube.txt')
  const exports = await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.publishExports)
  expect(exports).toEqual(['json', 'txt'].map(format => ({
    format, draft: { title: 'Cafe music', description: 'Rest and relax.', chapters, tags: 'cafe, instrumental', privacyStatus: 'unlisted' }
  })))
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('publish-dialog')).toHaveCount(0)
  // Closing the modal must not cancel the normal queue job.
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.cancelled)).toBe(0)
})

test('publishing export cancellation and entitlement revocation do not save a file', async ({ page }) => {
  await setup(page, 'preview', [{
    id: 'completed-pro-job', type: 'music-video', name: 'Completed video', status: 'completed',
    progress: 100, params: { audioPath: ['/a.mp3'] }, result: '/output.mp4', createdAt: 1
  }])
  await page.getByTestId('publish-open').click()
  const save = page.getByTestId('publish-save-json')
  await expect(save).toBeEnabled()
  await page.evaluate(() => { (window as unknown as { creatorTest: MockState }).creatorTest.publishMode = 'cancelled' })
  await save.click()
  await expect(save).toBeEnabled()
  await expect(page.getByTestId('publish-status')).toHaveCount(0)
  await page.evaluate(() => { (window as unknown as { creatorTest: MockState }).creatorTest.publishMode = 'storageError' })
  await save.click()
  await expect(page.getByTestId('publish-dialog').getByRole('alert')).toBeVisible()
  await page.evaluate(() => { (window as unknown as { creatorTest: MockState }).creatorTest.publishMode = 'notEntitled' })
  await save.click()
  await expect(page.getByTestId('publish-locked')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { creatorTest: MockState }).creatorTest.publishExports)).toEqual([])
})
