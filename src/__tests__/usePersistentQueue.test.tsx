/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react'
import { usePersistentQueue } from '@/hooks/usePersistentQueue'
import type { Job, JobStatus } from '@/types'

const job = (status: JobStatus, id: string): Job => ({
  id, type: 'video-loop', name: id, status, params: {}, progress: status === 'completed' ? 100 : 50,
  createdAt: 1
})

function setup() {
  const getQueue = jest.fn()
  const saveQueue = jest.fn().mockResolvedValue({ success: true })
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { getQueue, saveQueue } })
  return { getQueue, saveQueue }
}

afterEach(() => {
  Reflect.deleteProperty(window, 'electronAPI')
  jest.restoreAllMocks()
})

test('does not overwrite the stored queue before hydration and persists actual state changes', async () => {
  const { getQueue, saveQueue } = setup()
  let resolve: (value: { queue: Job[] }) => void = () => { throw new Error('Read did not start') }
  getQueue.mockImplementation(() => new Promise(r => { resolve = r }))
  const { result } = renderHook(usePersistentQueue)
  expect(result.current.ready).toBe(false)
  expect(saveQueue).not.toHaveBeenCalled()
  const completed = job('completed', 'done')
  await act(async () => resolve({ queue: [completed] }))
  expect(result.current.ready).toBe(true)
  expect(result.current.jobs).toEqual([completed])
  expect(saveQueue).toHaveBeenLastCalledWith({ queue: [completed] })
  const waiting = job('waiting', 'new')
  act(() => result.current.setJobs(prev => [...prev, waiting]))
  expect(saveQueue).toHaveBeenLastCalledWith({ queue: [completed, waiting] })
})

test.each([true, false])('recovers unfinished work only after an explicit decision (resume=%s)', async resume => {
  const { getQueue, saveQueue } = setup()
  getQueue.mockResolvedValue({ queue: [job('waiting', 'wait'), job('processing', 'running'), job('completed', 'done')] })
  const { result } = renderHook(usePersistentQueue)
  await waitFor(() => expect(result.current.ready).toBe(true))
  expect(result.current.jobs.map(item => item.status)).toEqual(['interrupted', 'interrupted', 'completed'])
  expect(result.current.interruptedCount).toBe(2)
  act(() => result.current.resolveRecovery(resume))
  const status = resume ? 'waiting' : 'cancelled'
  expect(result.current.jobs.map(item => item.status)).toEqual([status, status, 'completed'])
  expect(result.current.interruptedCount).toBe(0)
  expect(saveQueue).toHaveBeenLastCalledWith({ queue: result.current.jobs })
})

test('a failed read never erases stored jobs', async () => {
  const { getQueue, saveQueue } = setup()
  getQueue.mockRejectedValue(new Error('Failed read'))
  jest.spyOn(console, 'error').mockImplementation(() => {})
  const { result } = renderHook(usePersistentQueue)
  await waitFor(() => expect(result.current.ready).toBe(true))
  act(() => result.current.setJobs([job('completed', 'new')]))
  expect(saveQueue).not.toHaveBeenCalled()
})
