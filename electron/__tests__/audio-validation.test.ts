import { describe, it, expect, beforeEach, jest } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import ffmpeg from 'fluent-ffmpeg'
import { validateAudioFile, getAudioDuration } from '../utils/ffmpeg/metadataAnalyzer'

jest.mock('node:fs')
jest.mock('fluent-ffmpeg', () => Object.assign(jest.fn(), { ffprobe: jest.fn() }))
jest.mock('../utils/logger', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

const exists = jest.mocked(fs.existsSync)
const probe = jest.mocked(ffmpeg.ffprobe)
const makeCommand = jest.mocked(ffmpeg)

beforeEach(() => {
  jest.resetAllMocks()
  exists.mockReturnValue(true)
})

describe('production audio validation', () => {
  it('rejects missing inputs without invoking the encoder', async () => {
    exists.mockReturnValue(false)
    expect((await validateAudioFile('./missing.mp3')).valid).toBe(false)
    expect(probe).not.toHaveBeenCalled()
  })

  it('probes the absolute source path and returns the actual duration', async () => {
    probe.mockImplementation((_file, callback) => callback(null, {
      format: { duration: 120.5 }, streams: [], chapters: []
    } as ffmpeg.FfprobeData))
    expect(await validateAudioFile('./track.mp3')).toEqual({ valid: true, duration: 120.5 })
    expect(probe).toHaveBeenCalledWith(path.resolve('./track.mp3'), expect.any(Function))
  })

  it('retries through the command probe after the primary probe fails', async () => {
    probe.mockImplementation((_file, callback) => callback(new Error('primary probe failed'), {} as ffmpeg.FfprobeData))
    makeCommand.mockReturnValue({ ffprobe: (callback: (error: Error | null, data: unknown) => void) =>
      callback(null, { format: { duration: 42 } }) } as unknown as ffmpeg.FfmpegCommand)
    expect(await validateAudioFile('./track.mp3')).toEqual({ valid: true, duration: 42 })
  })

  it('returns a validation error when both probes fail', async () => {
    probe.mockImplementation((_file, callback) => callback(new Error('primary probe failed'), {} as ffmpeg.FfprobeData))
    makeCommand.mockReturnValue({ ffprobe: (callback: (error: Error) => void) =>
      callback(new Error('corrupted audio')) } as unknown as ffmpeg.FfmpegCommand)
    const result = await validateAudioFile('./broken.mp3')
    expect(result.valid).toBe(false)
    expect(result.duration).toBe(0)
    expect(result.error).toContain('broken.mp3')
  })

  it('propagates invalid input through the public duration function', async () => {
    exists.mockReturnValue(false)
    await expect(getAudioDuration('./missing.mp3')).rejects.toThrow('File not found')
  })
})

