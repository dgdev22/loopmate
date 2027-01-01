import type { Job } from '../types'

type JobDraft = Omit<Job, 'id' | 'status' | 'progress' | 'createdAt'>

export function createQueuedJobs(drafts: JobDraft[], createId: () => string, now: number): Job[] {
  return drafts.map(draft => ({
    ...draft,
    id: createId(),
    status: 'waiting',
    progress: 0,
    createdAt: now
  }))
}

/** Save resumable work rather than writing the queue on every FFmpeg progress event. */
export function snapshotQueue(jobs: Job[]): Job[] {
  return jobs.map(job => job.status === 'processing' ? { ...job, progress: 0 } : job)
}

/** A previous process cannot still be running following a restart. */
export function restoreQueue(jobs: Job[]): Job[] {
  return jobs.map(job => job.status === 'processing'
    ? { ...job, status: 'interrupted', progress: 0 }
    : job)
}
