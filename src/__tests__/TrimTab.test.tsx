/** @jest-environment jsdom */
import { describe, it, expect, beforeEach, jest } from '@jest/globals'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import '@testing-library/jest-dom'
import { TrimTab } from '@/components/tabs/TrimTab'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

const open = jest.fn<() => Promise<string | null>>()
const duration = jest.fn<(file: string) => Promise<number>>()
const queue = jest.fn<(file: string, start: number, end: number) => void>()

beforeEach(() => {
  jest.resetAllMocks()
  open.mockResolvedValue('/files/video.mp4')
  duration.mockResolvedValue(3)
  Object.defineProperty(window, 'electronAPI', {
    configurable: true, value: { openFileDialog: open, getTrimDuration: duration }
  })
})

function setup() {
  render(<TrimTab extensions={['.mp4']} onQueue={queue} />)
  return {
    choose: () => fireEvent.click(screen.getByText('trim.select')),
    submit: screen.getByTestId('trim-submit')
  }
}

describe('TrimTab', () => {
  it('keeps submit disabled until duration loads and passes an exact valid range', async () => {
    const { choose, submit } = setup()
    expect(submit).toBeDisabled()
    choose()
    const start = await screen.findByTestId('trim-start')
    const end = screen.getByTestId('trim-end')
    expect(end).toHaveValue(3)
    fireEvent.change(start, { target: { value: '2' } })
    fireEvent.change(end, { target: { value: '1' } })
    expect(submit).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('trim.invalidRange')
    fireEvent.change(end, { target: { value: '4' } })
    expect(submit).toBeDisabled()
    fireEvent.change(start, { target: { value: '' } })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByText('trim.reset'))
    expect(start).toHaveValue(0)
    expect(end).toHaveValue(3)
    const sliders = screen.getAllByRole('slider')
    fireEvent.change(sliders[0], { target: { value: '1.25' } })
    fireEvent.change(sliders[1], { target: { value: '2.75' } })
    expect(start).toHaveValue(1.25)
    expect(end).toHaveValue(2.75)
    expect(submit).toBeEnabled()
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(queue).toHaveBeenCalledWith('/files/video.mp4', 1.25, 2.75)
  })

  it('does not allow a stale duration response to replace a newer selection', async () => {
    let finish!: (value: number) => void
    duration.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    open.mockResolvedValueOnce('/files/old.mp4').mockResolvedValueOnce('/files/new.mp4')
    const { choose, submit } = setup()
    choose()
    await waitFor(() => expect(duration).toHaveBeenCalledWith('/files/old.mp4'))
    choose()
    expect(await screen.findByTestId('trim-end')).toHaveValue(3)
    await act(async () => finish(10))
    expect(screen.getByTestId('trim-end')).toHaveValue(3)
    fireEvent.click(submit)
    expect(queue).toHaveBeenCalledWith('/files/new.mp4', 0, 3)
  })

  it('blocks a corrupt replacement and permits a new selection after removal', async () => {
    const { choose, submit } = setup()
    choose()
    await waitFor(() => expect(submit).toBeEnabled())
    duration.mockRejectedValueOnce(new Error('Invalid video'))
    choose()
    expect(await screen.findByRole('alert')).toHaveTextContent('trim.readError')
    expect(submit).toBeDisabled()
    expect(screen.queryByTestId('trim-start')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('buttons.remove'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    choose()
    await waitFor(() => expect(submit).toBeEnabled())
  })
})
