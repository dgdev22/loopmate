/** @jest-environment jsdom */
import { describe, it, expect, beforeEach, jest } from '@jest/globals'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { OutputFileActions } from '@/components/OutputFileActions'
import { JobQueuePanel } from '@/components/JobQueuePanel'
import { HistoryPanel } from '@/components/HistoryPanel'
import type { FileActionResult, Job, HistoryItem } from '@/types'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}))

const outputFile = '/Users/creator/음악/playlist.mp4'
const mockOpen = jest.fn<(file: string) => Promise<FileActionResult>>()
const mockReveal = jest.fn<(file: string) => Promise<FileActionResult>>()

beforeEach(() => {
  jest.clearAllMocks()
  mockOpen.mockResolvedValue({ success: true })
  mockReveal.mockResolvedValue({ success: true })
  Object.defineProperty(window, 'electronAPI', {
    configurable: true, writable: true, value: { openFile: mockOpen, revealFile: mockReveal }
  })
})

describe('OutputFileActions', () => {
  it('shows the complete saved path and accessible action labels', () => {
    render(<OutputFileActions outputFile={outputFile} />)
    expect(screen.getByTitle(outputFile)).toHaveTextContent(outputFile)
    expect(screen.getByRole('button', { name: 'buttons.openFile' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'buttons.showInFolder' })).toBeEnabled()
  })

  it('opens the exact saved file', async () => {
    render(<OutputFileActions outputFile={outputFile} />)
    fireEvent.click(screen.getByRole('button', { name: 'buttons.openFile' }))
    await waitFor(() => expect(mockOpen).toHaveBeenCalledWith(outputFile))
    await waitFor(() => expect(screen.getByRole('button', { name: 'buttons.openFile' })).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reveals the exact saved file in the file manager', async () => {
    render(<OutputFileActions outputFile={outputFile} />)
    fireEvent.click(screen.getByRole('button', { name: 'buttons.showInFolder' }))
    await waitFor(() => expect(mockReveal).toHaveBeenCalledWith(outputFile))
  })

  it('shows a useful error when a previously saved file has moved or been deleted', async () => {
    mockOpen.mockResolvedValue({ success: false, error: 'not-found' })
    render(<OutputFileActions outputFile={outputFile} />)
    fireEvent.click(screen.getByRole('button', { name: 'buttons.openFile' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.outputFileMissing')
  })

  it('shows shell errors and clears the message after a successful retry', async () => {
    mockOpen.mockResolvedValueOnce({ success: false, error: 'open-failed' })
    render(<OutputFileActions outputFile={outputFile} />)
    const button = screen.getByRole('button', { name: 'buttons.openFile' })
    fireEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.openFileFailed')
    fireEvent.click(button)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('handles rejected IPC promises without an unhandled rejection', async () => {
    mockReveal.mockRejectedValue(new Error('IPC unavailable'))
    render(<OutputFileActions outputFile={outputFile} />)
    fireEvent.click(screen.getByRole('button', { name: 'buttons.showInFolder' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.revealFileFailed')
  })

  it('reports a missing desktop bridge instead of silently doing nothing', async () => {
    Object.defineProperty(window, 'electronAPI', { value: undefined })
    render(<OutputFileActions outputFile={outputFile} />)
    fireEvent.click(screen.getByRole('button', { name: 'buttons.openFile' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.openFileFailed')
  })

  it('disables both actions until the pending operation settles', async () => {
    let finish!: (result: FileActionResult) => void
    mockOpen.mockReturnValue(new Promise(resolve => { finish = resolve }))
    render(<OutputFileActions outputFile={outputFile} />)
    const open = screen.getByRole('button', { name: 'buttons.openFile' })
    const reveal = screen.getByRole('button', { name: 'buttons.showInFolder' })
    fireEvent.click(open)
    expect(open).toBeDisabled()
    expect(reveal).toBeDisabled()
    finish({ success: true })
    await waitFor(() => expect(open).toBeEnabled())
    expect(reveal).toBeEnabled()
  })
})

describe('completed output integration', () => {
  const job: Job = {
    id: 'completed-job', type: 'music-video', status: 'completed', progress: 100,
    name: 'Playlist', params: { audioPath: ['/music/one.mp3', '/music/two.mp3'] },
    createdAt: 1, result: outputFile
  }

  it('exposes file actions directly in the completed job queue', () => {
    render(<JobQueuePanel jobs={[job]} onCancelJob={async () => {}} onRemoveJob={() => {}} />)
    expect(screen.getByTitle(outputFile)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'buttons.showInFolder' })).toBeInTheDocument()
  })

  it('does not expose output actions for unfinished jobs with stale result metadata', () => {
    render(<JobQueuePanel jobs={[{ ...job, status: 'processing' }]}
      onCancelJob={async () => {}} onRemoveJob={() => {}} />)
    expect(screen.queryByRole('button', { name: 'buttons.openFile' })).not.toBeInTheDocument()
  })

  it('exposes the same actions in persisted history', () => {
    const item: HistoryItem = {
      id: job.id, type: job.type, name: job.name, status: 'completed',
      inputFiles: ['/music/one.mp3'], outputFile, createdAt: 1
    }
    render(<HistoryPanel history={[item]} onDeleteItem={() => {}} onClearHistory={() => {}} />)
    expect(screen.getByTitle(outputFile)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'buttons.showInFolder' })).toBeInTheDocument()
  })
})
