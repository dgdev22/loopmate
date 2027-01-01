import { useState, useEffect, useCallback, useRef } from 'react'
import { HistoryItem } from '@/types'

interface UseHistoryReturn {
  history: HistoryItem[]
  isLoading: boolean
  error: string | null
  saveHistory: (item: HistoryItem) => void
  deleteHistoryItem: (id: string) => void
  clearHistory: () => void
  updateHistoryItem: (id: string, updates: Partial<HistoryItem>) => void
}

const HISTORY_STORAGE_KEY = 'lemon-video-history'
const MAX_HISTORY_ITEMS = 100

/** Only restore records the history cards can safely render. Preserve legacy
 * records with ISO dates, optional output paths and chapter markers. */
function normalizeHistoryItem(value: unknown): HistoryItem | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string' ||
    (raw.type !== 'music-video' && raw.type !== 'video-loop' && raw.type !== 'video-concat' && raw.type !== 'creator-audio') ||
    (raw.status !== 'completed' && raw.status !== 'failed') ||
    !Array.isArray(raw.inputFiles) || !raw.inputFiles.every(file => typeof file === 'string')) return null
  const createdAt = typeof raw.createdAt === 'string' ? Date.parse(raw.createdAt) : raw.createdAt
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt < 0) return null
  const item: HistoryItem = {
    id: raw.id, name: raw.name, type: raw.type, status: raw.status, inputFiles: [...raw.inputFiles], createdAt
  }
  if (typeof raw.outputFile === 'string') item.outputFile = raw.outputFile
  if (typeof raw.error === 'string') item.error = raw.error
  if (typeof raw.timestampText === 'string') item.timestampText = raw.timestampText
  if (typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0) item.duration = raw.duration
  if (raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params)) {
    const params = raw.params as Record<string, unknown>
    item.params = {}
    if (typeof params.iterations === 'number' && Number.isFinite(params.iterations)) item.params.iterations = params.iterations
    if (typeof params.imageUsed === 'boolean') item.params.imageUsed = params.imageUsed
    if (typeof params.targetSeconds === 'number' && Number.isFinite(params.targetSeconds)) item.params.targetSeconds = params.targetSeconds
    if (params.outputFormat === 'mp3' || params.outputFormat === 'm4a') item.params.outputFormat = params.outputFormat
  }
  return item
}

function restoreHistory(value: unknown): HistoryItem[] {
  if (!Array.isArray(value)) return []
  const items: HistoryItem[] = []
  const seen = new Set<string>()
  for (const candidate of value) {
    const item = normalizeHistoryItem(candidate)
    if (!item || seen.has(item.id)) continue
    items.push(item)
    seen.add(item.id)
    if (items.length >= MAX_HISTORY_ITEMS) break
  }
  return items
}

/** Local history remains usable when persistence fails. Never perform storage
 * side effects inside a React state updater: StrictMode can replay updaters. */
export function useHistory(): UseHistoryReturn {
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const isInitialized = useRef(false)
  const latest = useRef<HistoryItem[]>([])

  const applySnapshot = useCallback((data: HistoryItem[]) => {
    latest.current = data
    setHistory(data)
  }, [])

  useEffect(() => {
    if (isInitialized.current) return
    isInitialized.current = true
    try {
      const saved = localStorage.getItem(HISTORY_STORAGE_KEY)
      if (saved) applySnapshot(restoreHistory(JSON.parse(saved)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load history')
      console.error('Failed to load history:', e)
    } finally { setIsLoading(false) }
  }, [applySnapshot])

  const persist = useCallback((data: HistoryItem[]) => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(data))
      applySnapshot(data)
      setError(null)
    } catch (e) {
      console.error('Failed to save history:', e)
      if (e instanceof Error && e.name === 'QuotaExceededError') {
        try {
          const reduced = data.slice(0, Math.floor(MAX_HISTORY_ITEMS / 2))
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(reduced))
          applySnapshot(reduced)
          setError('Storage quota exceeded. Older items were removed.')
          return
        } catch (retryError) {
          console.error('Failed to save even after reducing data:', retryError)
        }
      }
      // Retain all unsaved entries in memory, clearly distinguish persistence failure.
      applySnapshot(data)
      setError(e instanceof Error ? e.message : 'Failed to save history')
    }
  }, [applySnapshot])

  const saveHistory = useCallback((value: HistoryItem) => {
    const item = normalizeHistoryItem(value)
    if (!item) {
      setError('Invalid history item')
      return
    }
    persist([item, ...latest.current.filter(record => record.id !== item.id)].slice(0, MAX_HISTORY_ITEMS))
  }, [persist])

  const updateHistoryItem = useCallback((id: string, updates: Partial<HistoryItem>) => {
    const index = latest.current.findIndex(item => item.id === id)
    if (index === -1) return
    const next = normalizeHistoryItem({ ...latest.current[index], ...updates, id })
    if (!next) { setError('Invalid history item'); return }
    const data = [...latest.current]
    data[index] = next
    persist(data)
  }, [persist])

  const deleteHistoryItem = useCallback((id: string) => {
    const data = latest.current.filter(item => item.id !== id)
    if (data.length !== latest.current.length) persist(data)
  }, [persist])

  const clearHistory = useCallback(() => {
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY)
      applySnapshot([])
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to clear history')
      console.error('Failed to clear history:', e)
    }
  }, [applySnapshot])

  return { history, isLoading, error, saveHistory, deleteHistoryItem, clearHistory, updateHistoryItem }
}

// Optional: Additional hook to get history statistics
export function useHistoryStats(history: HistoryItem[]) {
  return {
    totalItems: history.length,
    recentItems: history.slice(0, 10),
    oldestItem: history[history.length - 1],
    newestItem: history[0]
  }
}