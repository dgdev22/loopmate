import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let selection = 0
    Object.defineProperty(window, 'electronAPI', { value: {
      getLanguage: async () => ({ language: 'en' }),
      getQueue: async () => ({ queue: [] }),
      saveQueue: async () => ({ success: true }),
      openFileDialog: async (_type: string, multiple: boolean) => multiple
        ? ['/files/one.mp4', '/files/two.mp4']
        : selection++ === 0 ? '/files/clip.mp4' : '/files/broken.mp4',
      getTrimDuration: async (file: string) => {
        if (file.includes('broken')) throw new Error('Invalid file')
        return 3
      },
      trimVideo: async (data: object) => {
        localStorage.setItem('trim-request', JSON.stringify(data))
        return '/files/clip_trimmed.mp4'
      },
      concatVideos: async (data: object) => {
        localStorage.setItem('concat-request', JSON.stringify(data))
        return '/files/two_merged.mp4'
      },
      getVideoDuration: async () => 3,
      showNotification: async () => {}
    } })
  })
  await page.goto('/')
})

test('trim controls validate the range, reset it, and queue exactly the requested segment', async ({ page }) => {
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-trim').click()
  const submit = page.getByTestId('trim-submit')
  await expect(submit).toBeDisabled()
  await page.getByText('Select a video', { exact: true }).click()
  const start = page.getByTestId('trim-start')
  const end = page.getByTestId('trim-end')
  await expect(end).toHaveValue('3')
  await start.fill('2')
  await end.fill('1')
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('end after the start')
  await end.fill('4')
  await expect(submit).toBeDisabled()
  await page.getByRole('button', { name: 'Reset range' }).click()
  await expect(start).toHaveValue('0')
  await expect(end).toHaveValue('3')
  await start.fill('1.25')
  await end.fill('2.75')
  await expect(page.getByTestId('trim-result-duration')).toContainText('1.5 sec')
  // Switching tools preserves a partially configured selection.
  await page.getByTestId('menu-loop').click()
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-trim').click()
  await expect(start).toHaveValue('1.25')
  await expect(end).toHaveValue('2.75')
  await submit.click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('trim-request') || 'null')))
    .toEqual({ inputPath: '/files/clip.mp4', start: 1.25, end: 2.75 })
  await expect(page.getByTitle('/files/clip_trimmed.mp4')).toBeVisible()
})

test('unreadable video clears the previous valid range and disables trim', async ({ page }) => {
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-trim').click()
  const zone = page.getByTestId('tab-trim').getByRole('region').first()
  await page.getByText('Select a video', { exact: true }).click()
  await expect(page.getByTestId('trim-submit')).toBeEnabled()
  // Selected file drop zone remains a button for replacing the current selection.
  await zone.getByRole('button').first().click()
  await expect(page.getByRole('alert')).toContainText('Could not read this video')
  await expect(page.getByTestId('trim-submit')).toBeDisabled()
  await expect(page.getByTestId('trim-start')).toHaveCount(0)
})

test('concat move buttons reorder clips and submit the displayed order', async ({ page }) => {
  await page.getByTestId('menu-tools').click()
  await page.getByTestId('menu-concat').click()
  await page.getByText('Add Video', { exact: true }).click()
  const clips = page.getByTestId('concat-clip')
  await expect(clips).toHaveCount(2)
  await expect(clips.first().getByRole('button', { name: 'Move up' })).toBeDisabled()
  await expect(clips.last().getByRole('button', { name: 'Move down' })).toBeDisabled()
  await clips.last().getByRole('button', { name: 'Move up' }).click()
  await expect(clips.first()).toContainText('two.mp4')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('concat-request') || 'null')?.videoPaths))
    .toEqual(['/files/two.mp4', '/files/one.mp4'])
  await expect(page.getByTitle('/files/two_merged.mp4')).toBeVisible()
})
