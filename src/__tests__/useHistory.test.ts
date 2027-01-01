/**
 * @jest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals'
import { renderHook, act } from '@testing-library/react'
import { useHistory, useHistoryStats } from '@/hooks/useHistory'
import { StrictMode } from 'react'
import { HistoryItem } from '@/types'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value
    },
    removeItem: (key: string) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    }
  }
})()

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock
})

describe('useHistory Hook', () => {
  beforeEach(() => {
    localStorageMock.clear()
  })

  afterEach(() => {
    localStorageMock.clear()
  })

  it('should initialize with empty history', () => {
    const { result } = renderHook(() => useHistory())
    expect(result.current.history).toEqual([])
  })

  it('should load history from localStorage on mount', () => {
    const savedHistory: HistoryItem[] = [
      {
        id: '1',
        type: 'music-video',
        name: 'Test Job',
        status: 'completed',
        inputFiles: ['/path/to/file.mp3'],
        outputFile: '/path/to/output.mp4',
        createdAt: Date.now()
      }
    ]
    localStorageMock.setItem('lemon-video-history', JSON.stringify(savedHistory))

    const { result } = renderHook(() => useHistory())
    expect(result.current.history).toHaveLength(1)
    expect(result.current.history[0].id).toBe('1')
    expect(result.current.history[0].name).toBe('Test Job')
  })

  it('should save history item', () => {
    const { result } = renderHook(() => useHistory())
    
    const newItem: HistoryItem = {
      id: '2',
      type: 'video-loop',
      name: 'Loop Video',
      status: 'completed',
      inputFiles: ['/path/to/video.mp4'],
      outputFile: '/path/to/output.mp4',
      createdAt: Date.now()
    }

    act(() => {
      result.current.saveHistory(newItem)
    })

    expect(result.current.history).toHaveLength(1)
    expect(result.current.history[0].id).toBe('2')
    expect(localStorageMock.getItem('lemon-video-history')).toBeTruthy()
  })

  it('should limit history to 100 items', () => {
    const { result } = renderHook(() => useHistory())
    
    // Add 101 items
    act(() => {
      for (let i = 0; i < 101; i++) {
        result.current.saveHistory({
          id: `item-${i}`,
          type: 'music-video',
          name: `Job ${i}`,
          status: 'completed',
          inputFiles: ['/path/to/file.mp3'],
          createdAt: Date.now()
        })
      }
    })

    expect(result.current.history).toHaveLength(100)
    expect(result.current.history[0].id).toBe('item-100') // Most recent
    expect(result.current.history[99].id).toBe('item-1') // Oldest
  })

  it('should delete history item by id', () => {
    const { result } = renderHook(() => useHistory())
    
    const item1: HistoryItem = {
      id: '1',
      type: 'music-video',
      name: 'Job 1',
      status: 'completed',
      inputFiles: ['/path/to/file.mp3'],
      createdAt: Date.now()
    }
    
    const item2: HistoryItem = {
      id: '2',
      type: 'video-loop',
      name: 'Job 2',
      status: 'completed',
      inputFiles: ['/path/to/video.mp4'],
      createdAt: Date.now()
    }

    act(() => {
      result.current.saveHistory(item1)
      result.current.saveHistory(item2)
    })

    expect(result.current.history).toHaveLength(2)

    act(() => {
      result.current.deleteHistoryItem('1')
    })

    expect(result.current.history).toHaveLength(1)
    expect(result.current.history[0].id).toBe('2')
  })

  it('should clear all history', () => {
    const { result } = renderHook(() => useHistory())
    
    act(() => {
      result.current.saveHistory({
        id: '1',
        type: 'music-video',
        name: 'Job 1',
        status: 'completed',
        inputFiles: ['/path/to/file.mp3'],
        createdAt: Date.now()
      })
    })

    expect(result.current.history).toHaveLength(1)

    act(() => {
      result.current.clearHistory()
    })

    expect(result.current.history).toHaveLength(0)
    expect(localStorageMock.getItem('lemon-video-history')).toBeNull()
  })

  it('should handle corrupted localStorage data gracefully', () => {
    localStorageMock.setItem('lemon-video-history', 'invalid json')
    
    // Should not throw error
    const { result } = renderHook(() => useHistory())
    expect(result.current.history).toEqual([])
  })

  it('should preserve timestampText for concat jobs', () => {
    const { result } = renderHook(() => useHistory())
    
    const concatItem: HistoryItem = {
      id: 'concat-1',
      type: 'video-concat',
      name: 'Concat Job',
      status: 'completed',
      inputFiles: ['/path/to/video1.mp4', '/path/to/video2.mp4'],
      outputFile: '/path/to/output.mp4',
      timestampText: '00:00 - Video 1\n05:30 - Video 2',
      createdAt: Date.now()
    }

    act(() => {
      result.current.saveHistory(concatItem)
    })

    expect(result.current.history[0].timestampText).toBe('00:00 - Video 1\n05:30 - Video 2')
  })
})


describe('history recovery and persistence failures', () => {
  const key = 'lemon-video-history'
  const item = (id: string): HistoryItem => ({
    id, name: 'Music ' + id, type: 'creator-audio', status: 'completed', inputFiles: ['/a.wav'],
    outputFile: '/output-' + id + '.mp3', createdAt: 100, params: { targetSeconds: 3600, outputFormat: 'mp3' }
  })
  beforeEach(() => { localStorageMock.clear(); jest.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { jest.restoreAllMocks(); localStorageMock.clear() })

  it('restores only renderable records, including existing video and audio entries and old ISO dates', () => {
    const legacy = { ...item('old'), type: 'video-concat', createdAt: '2025-01-01T00:00:00.000Z',
      timestampText: '00:00 Intro', duration: 100, params: { iterations: 2, imageUsed: false } }
    localStorageMock.setItem(key, JSON.stringify([null, { id: 'broken' }, item('new'), legacy, item('new'),
      { ...item('bad'), createdAt: 'oops' }, { ...item('bad2'), inputFiles: [1] }]))
    const { result } = renderHook(() => useHistory())
    expect(result.current.history.map(record => record.id)).toEqual(['new', 'old'])
    expect(result.current.history[0]).toMatchObject({ type: 'creator-audio', params: { targetSeconds: 3600, outputFormat: 'mp3' } })
    expect(result.current.history[1]).toMatchObject({ type: 'video-concat', createdAt: Date.parse(legacy.createdAt),
      timestampText: '00:00 Intro', params: { iterations: 2, imageUsed: false } })
    expect(result.current.isLoading).toBe(false)
  })
  it('updates, deduplicates and skips unknown IDs without unnecessary persistence', () => {
    const { result } = renderHook(() => useHistory())
    const writes = jest.spyOn(localStorageMock, 'setItem')
    act(() => {
      result.current.saveHistory(item('1'))
      result.current.saveHistory({ ...item('1'), name: 'Renamed' })
      result.current.updateHistoryItem('1', { name: 'Updated', id: 'different' })
      result.current.updateHistoryItem('missing', { name: 'Missing' })
      result.current.deleteHistoryItem('missing')
    })
    expect(result.current.history).toHaveLength(1)
    expect(result.current.history[0]).toMatchObject({ id: '1', name: 'Updated' })
    expect(writes).toHaveBeenCalledTimes(3)
    expect(JSON.parse(localStorageMock.getItem(key)!)).toEqual(result.current.history)
  })
  it('does not replay storage writes in StrictMode and rejects malformed inputs', () => {
    const { result } = renderHook(() => useHistory(), { wrapper: StrictMode })
    const writes = jest.spyOn(localStorageMock, 'setItem')
    act(() => {
      result.current.saveHistory(item('first'))
      result.current.saveHistory(null as unknown as HistoryItem)
    })
    expect(writes).toHaveBeenCalledTimes(1)
    expect(result.current.error).toBe('Invalid history item')
    expect(result.current.history).toEqual([item('first')])
    expect(useHistoryStats(result.current.history)).toMatchObject({ totalItems: 1, newestItem: item('first'), oldestItem: item('first') })
  })
  it('ignores a non-array snapshot and does not overwrite the old storage on load', () => {
    localStorageMock.setItem(key, JSON.stringify({ version: 2 }))
    const { result } = renderHook(() => useHistory())
    expect(result.current.history).toEqual([])
    expect(localStorageMock.getItem(key)).toBe(JSON.stringify({ version: 2 }))
  })
  it('keeps the same trimmed data in memory and storage when quota retry succeeds', () => {
    localStorageMock.setItem(key, JSON.stringify(Array.from({ length: 100 }, (_, i) => item('old-' + i))))
    const { result } = renderHook(() => useHistory())
    jest.spyOn(localStorageMock, 'setItem').mockImplementationOnce(() => {
      throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
    })
    act(() => result.current.saveHistory(item('new')))
    expect(result.current.history).toHaveLength(50)
    expect(result.current.history[0].id).toBe('new')
    expect(JSON.parse(localStorageMock.getItem(key)!)).toEqual(result.current.history)
    expect(result.current.error).toContain('quota')
  })
  it('retains unsaved entries in memory if storage fails and does not pretend clearing succeeded', () => {
    localStorageMock.setItem(key, JSON.stringify([item('old')]))
    const { result } = renderHook(() => useHistory())
    const save = jest.spyOn(localStorageMock, 'setItem').mockImplementation(() => { throw new Error('disk unavailable') })
    act(() => result.current.saveHistory(item('new')))
    expect(result.current.history).toHaveLength(2)
    expect(result.current.error).toBe('disk unavailable')
    expect(JSON.parse(localStorageMock.getItem(key)!)).toEqual([item('old')])
    save.mockRestore()
    jest.spyOn(localStorageMock, 'removeItem').mockImplementationOnce(() => { throw new Error('cannot clear') })
    act(() => result.current.clearHistory())
    expect(result.current.history).toHaveLength(2)
    expect(result.current.error).toBe('cannot clear')
  })
  it('retains entries if even the quota retry fails, and refuses invalid updates', () => {
    const { result } = renderHook(() => useHistory())
    const save = jest.spyOn(localStorageMock, 'setItem').mockImplementation(() => {
      throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
    })
    act(() => result.current.saveHistory(item('new')))
    expect(save).toHaveBeenCalledTimes(2)
    expect(result.current.history).toEqual([item('new')])
    expect(result.current.error).toBe('quota')
    save.mockRestore()
    act(() => result.current.updateHistoryItem('new', { inputFiles: [1] as unknown as string[] }))
    expect(result.current.history).toEqual([item('new')])
    expect(result.current.error).toBe('Invalid history item')
  })
})
