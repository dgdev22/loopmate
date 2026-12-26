import { test, expect } from '@playwright/test'

const outputFile = '/Users/creator/음악/playlist.mp4'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ outputFile }) => {
    localStorage.setItem('lemon-video-history', JSON.stringify([{
      id: 'saved-playlist', type: 'music-video', name: 'Saved playlist', status: 'completed',
      inputFiles: ['/music/one.mp3', '/music/two.mp3'], outputFile, createdAt: 1
    }]))
    Object.defineProperty(window, 'electronAPI', { value: {
      getLanguage: async () => ({ language: 'en' }),
      getQueue: async () => ({ queue: [] }),
      openFile: async (file: string) => {
        localStorage.setItem('last-opened-file', file)
        return { success: false, error: 'not-found' }
      },
      revealFile: async (file: string) => {
        localStorage.setItem('last-revealed-file', file)
        return { success: true }
      }
    } })
  }, { outputFile })
  await page.goto('/')
  await page.getByRole('button', { name: 'History tab' }).click()
})

test('saved history shows the full path and can reveal the result', async ({ page }) => {
  await expect(page.getByTitle(outputFile)).toBeVisible()
  await page.getByRole('button', { name: 'Show in folder' }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('last-revealed-file'))).toBe(outputFile)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('opening a missing result gives feedback and lets the user retry another action', async ({ page }) => {
  await page.getByRole('button', { name: 'Open File', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('may have been moved or deleted')
  await page.getByRole('button', { name: 'Show in folder' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('saved paths remain readable in a narrow desktop window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.getByTitle(outputFile)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show in folder' })).toBeVisible()
})
