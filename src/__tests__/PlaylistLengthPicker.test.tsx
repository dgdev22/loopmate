/** @jest-environment jsdom */
import { describe, it, expect, jest } from '@jest/globals'
import { render, screen, fireEvent } from '@testing-library/react'
import '@testing-library/jest-dom'
import { useState } from 'react'
import { PlaylistLengthPicker } from '@/components/PlaylistLengthPicker'
import { playlistTarget, isValidPlaylistTarget, type PlaylistLength } from '@/lib/playlistLength'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { count?: number }) => options ? key + ':' + options.count : key })
}))

function Harness() {
  const [value, setValue] = useState<PlaylistLength>({ mode: 'original', minutes: '60' })
  return <PlaylistLengthPicker value={value} onChange={setValue} sourceSeconds={1800} loading={false} trackCount={10} gapSeconds={0} />
}

describe('playlist output length', () => {
  it('supports 10-hour presets with an exact target in seconds', () => {
    expect(playlistTarget({ mode: '10h', minutes: '' })).toBe(36000)
    expect(playlistTarget({ mode: 'original', minutes: '60' })).toBeUndefined()
    expect(playlistTarget({ mode: '1h', minutes: '' })).toBe(3600)
    expect(playlistTarget({ mode: '3h', minutes: '' })).toBe(10800)
  })

  it('validates custom durations and rejects invalid or runaway target lengths', () => {
    for (const minutes of ['', ' ', '0', '-2', 'NaN', 'Infinity', '720.01']) {
      expect(playlistTarget({ mode: 'custom', minutes })).toBeNull()
    }
    expect(playlistTarget({ mode: 'custom', minutes: '0.15' })).toBe(9)
    expect(playlistTarget({ mode: 'custom', minutes: '720' })).toBe(43200)
    for (const invalid of [undefined, null, '8', -1, 0, 1.5, NaN, Infinity, 43201]) {
      expect(isValidPlaylistTarget(invalid)).toBe(false)
    }
  })

  it('shows the source duration, target duration and estimated playlist cycles', () => {
    render(<Harness />)
    expect(screen.getByTestId('playlist-output-duration')).toHaveTextContent('30:00')
    fireEvent.click(screen.getByTestId('playlist-length-10h'))
    expect(screen.getByTestId('playlist-output-duration')).toHaveTextContent('10:00:00')
    expect(screen.getByText('playlist.cycles:20')).toBeVisible()
    expect(screen.getByTestId('playlist-length-10h')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('playlist-length-original'))
    expect(screen.getByTestId('playlist-output-duration')).toHaveTextContent('30:00')
  })

  it('updates custom output length and flags invalid values without stale duration', () => {
    render(<Harness />)
    fireEvent.click(screen.getByTestId('playlist-length-custom'))
    const input = screen.getByTestId('playlist-custom-minutes')
    fireEvent.change(input, { target: { value: '0.15' } })
    expect(screen.getByTestId('playlist-output-duration')).toHaveTextContent('00:09')
    fireEvent.change(input, { target: { value: '800' } })
    expect(screen.getByRole('alert')).toHaveTextContent('playlist.invalidLength')
    expect(screen.queryByTestId('playlist-output-duration')).not.toBeInTheDocument()
  })
})
