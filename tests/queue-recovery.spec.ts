import { test, expect } from '@playwright/test'

const output = '/fixtures/clip_looped_2x.mp4'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(outputFile => {
    const queue = [{
      id: 'unfinished', type: 'video-loop', status: 'processing', progress: 50, name: 'Recovered clip',
      params: { videoPath: '/fixtures/clip.mp4', iterations: 2 }, createdAt: 1
    }]
    localStorage.setItem('process-calls', '0')
    Object.defineProperty(window, 'electronAPI', { value: {
      getLanguage: async () => ({ language: 'en' }),
      getQueue: async () => ({ queue }),
      saveQueue: async (data: { queue: unknown[] }) => {
        localStorage.setItem('saved-queue', JSON.stringify(data.queue))
        return { success: true }
      },
      processVideo: async () => {
        localStorage.setItem('process-calls', '1')
        return outputFile
      }
    } })
  }, output)
  await page.goto('/')
  await expect(page.getByRole('alertdialog')).toBeVisible()
})

test('unfinished queue does not start encoding until the user resumes', async ({ page }) => {
  expect(await page.evaluate(() => localStorage.getItem('process-calls'))).toBe('0')
  await page.getByRole('button', { name: 'Yes, Resume' }).click()
  await expect(page.getByTitle(output)).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('saved-queue') || '[]')[0]?.status)).toBe('completed')
  expect(await page.evaluate(() => localStorage.getItem('process-calls'))).toBe('1')
})

test('cancelling recovery persists cancellation rather than rerunning', async ({ page }) => {
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('saved-queue') || '[]')[0]?.status)).toBe('cancelled')
  expect(await page.evaluate(() => localStorage.getItem('process-calls'))).toBe('0')
})
