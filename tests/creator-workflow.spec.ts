import { test, expect, type Page } from '@playwright/test'
import type { Job } from '../src/types'
import type { CreatorTemplate, CreatorTemplateDraft, CreatorJobDraft } from '../src/types/creator'

interface MockState {
  started: string[][]
  cancelled: number
  queue: Job[]
  finish: (() => void) | null
}

async function setup(page: Page, access: 'preview' | 'unavailable', initialQueue: Job[] = []) {
  await page.addInitScript(({ access, initialQueue }) => {
    const state: MockState = { started: [], cancelled: 0, queue: initialQueue, finish: null }
    let templates: CreatorTemplate[] = []
    const ok = <T,>(value: T) => ({ ok: true as const, value })
    const files = ['/a.mp3', '/b.mp3', '/c.mp3']
    Object.defineProperty(window, 'creatorTest', { value: state })
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getLanguage: async () => ({ language: 'en' }),
        getQueue: async () => ({ queue: state.queue }),
        saveQueue: async ({ queue }: { queue: Job[] }) => { state.queue = queue; return { success: true } },
        getCreatorAccess: async () => access,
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
    progress: 100, params: { audioPath: ['/a.mp3'] }, result: '/output.mp4', createdAt: 1
  }])
  await page.getByTestId('creator-toggle').click()
  await expect(page.getByTestId('creator-locked')).toBeVisible()
  await expect(page.getByTestId('creator-save')).toHaveCount(0)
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
