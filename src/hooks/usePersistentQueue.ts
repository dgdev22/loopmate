import { useEffect, useState } from 'react'
import type { Job } from '@/types'

/** Load before saving; a failed read must never overwrite stored jobs with an empty queue. */
export function usePersistentQueue() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [ready, setReady] = useState(false)
  const [writable, setWritable] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        if (!window.electronAPI?.getQueue) return
        const { queue } = await window.electronAPI.getQueue()
        if (!active || !Array.isArray(queue)) return
        // Loading a previous session must not silently resume unfinished encodes.
        const restored = queue.map(job =>
          job.status === 'processing' || job.status === 'waiting'
            ? { ...job, status: 'interrupted' as const, progress: 0 }
            : job
        )
        setJobs(current => [...restored, ...current])
        setWritable(true)
      } catch (error) {
        console.error('Failed to load queue:', error)
      } finally {
        if (active) setReady(true)
      }
    }
    void load()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!writable || !window.electronAPI?.saveQueue) return
    window.electronAPI.saveQueue({ queue: jobs }).catch(error => {
      console.error('Failed to save queue:', error)
    })
  }, [jobs, writable])

  const interruptedCount = jobs.filter(job => job.status === 'interrupted').length
  function resolveRecovery(resume: boolean) {
    setJobs(current => current.map(job => job.status === 'interrupted'
      ? { ...job, status: resume ? 'waiting' : 'cancelled', progress: 0, error: undefined }
      : job
    ))
  }

  return { jobs, setJobs, ready, interruptedCount, resolveRecovery }
}
