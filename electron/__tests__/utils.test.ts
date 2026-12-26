import { describe, it, expect, beforeEach, jest } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { getSafeOutputPath, cleanupTempFiles } from '../utils/ffmpeg/videoProcessor'

jest.mock('node:fs')
jest.mock('fluent-ffmpeg')
jest.mock('../utils/logger', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

const exists = jest.mocked(fs.existsSync)
const remove = jest.mocked(fs.rmSync)
const output = path.join(os.tmpdir(), 'track.mp4')

beforeEach(() => jest.resetAllMocks())

describe('production output path selection', () => {
  it('keeps the desired name when it is available', () => {
    exists.mockReturnValue(false)
    expect(getSafeOutputPath(output)).toBe(output)
  })

  it('preserves an existing video by finding a numbered name', () => {
    const occupied = new Set([output, path.join(os.tmpdir(), 'track (1).mp4'), path.join(os.tmpdir(), 'track (2).mp4')])
    exists.mockImplementation(file => occupied.has(String(file)))
    expect(getSafeOutputPath(output)).toBe(path.join(os.tmpdir(), 'track (3).mp4'))
  })

  it('handles non-ASCII filenames and extension-like directory names', () => {
    exists.mockReturnValue(false)
    const desired = path.join(os.tmpdir(), 'source.mp3', '음악.mp4')
    expect(getSafeOutputPath(desired)).toBe(desired)
  })
})

describe('production temporary-file cleanup', () => {
  it('removes existing intermediates and skips missing ones', () => {
    exists.mockImplementation(file => String(file).endsWith('exists.mp3'))
    const existing = path.join(os.tmpdir(), 'exists.mp3')
    cleanupTempFiles([existing, path.join(os.tmpdir(), 'missing.mp3')])
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith(existing, expect.any(Object))
  })

  it('continues cleanup after a locked file', () => {
    exists.mockReturnValue(true)
    remove.mockImplementationOnce(() => { throw new Error('locked') })
    const second = path.join(os.tmpdir(), 'second.mp3')
    expect(() => cleanupTempFiles([output, second])).not.toThrow()
    expect(remove).toHaveBeenLastCalledWith(second, expect.any(Object))
  })
})

