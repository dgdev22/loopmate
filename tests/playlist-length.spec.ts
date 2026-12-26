import { test, expect } from '@playwright/test'

test('music-first flow supports 10 hours, editable order, invalid custom duration and persisted target', async ({ page }) => {
  await page.addInitScript(() => {
    const api = {
      getLanguage: async () => ({ language: 'en' }),
      getQueue: async () => ({ queue: [] }),
      saveQueue: async ({ queue }: { queue: unknown[] }) => { localStorage.setItem('saved-queue', JSON.stringify(queue)); return { success: true } },
      openFileDialog: async () => ['/files/one.mp3', '/files/two.mp3'],
      getAudioDuration: async () => 900,
      createFromImage: async (data: object) => {
        localStorage.setItem('playlist-request', JSON.stringify(data))
        return JSON.stringify({ outputPath: '/files/two_playlist_9s.mp4', timestamps: '00:00 - two' })
      },
      showNotification: async () => {}
    }
    Object.defineProperty(window, 'electronAPI', { value: api })
  })
  await page.goto('/')
  await expect(page.getByTestId('tab-image-music')).toBeVisible()
  await expect(page.getByTestId('menu-tools')).toBeVisible()
  await expect(page.getByTestId('menu-trim')).toHaveCount(0)
  await page.getByText('Add Music', { exact: true }).click()
  await expect(page.getByTestId('playlist-source-duration')).toContainText('30:00')
  await page.getByTestId('playlist-length-10h').click()
  await expect(page.getByTestId('playlist-output-duration')).toHaveText('10:00:00')
  await expect(page.getByText('Playlist cycles: 20')).toBeVisible()
  const clips = page.getByTestId('playlist-track')
  await clips.last().getByRole('button', { name: 'Move up' }).click()
  await expect(clips.first()).toContainText('two.mp3')
  await page.getByTestId('playlist-length-custom').click()
  await page.getByTestId('playlist-custom-minutes').fill('800')
  await expect(page.getByTestId('playlist-submit')).toBeDisabled()
  await page.getByTestId('playlist-custom-minutes').fill('0.15')
  await expect(page.getByTestId('playlist-output-duration')).toHaveText('00:09')
  await page.getByTestId('menu-tools').click()
  await expect(page.getByTestId('tab-tools')).toBeVisible()
  await page.getByTestId('menu-image-music').click()
  await expect(page.getByTestId('playlist-custom-minutes')).toHaveValue('0.15')
  await page.getByTestId('playlist-submit').click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('playlist-request') || 'null')))
    .toMatchObject({ audioPath: ['/files/two.mp3', '/files/one.mp3'], targetDurationSeconds: 9, imagePath: '' })
  await expect(page.getByTitle('/files/two_playlist_9s.mp4')).toBeVisible()
  await expect.poll(() => page.evaluate(() => {
    const queue = JSON.parse(localStorage.getItem('saved-queue') || '[]')
    return queue.some((job: { params: { targetDurationSeconds?: number }; status: string }) => job.params.targetDurationSeconds === 9 && job.status === 'completed')
  })).toBe(true)
})
