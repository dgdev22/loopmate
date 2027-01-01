import { describe, expect, it } from '@jest/globals'
import { iterationsForTargetDuration, isValidLoopIterations, MAX_LOOP_ITERATIONS, streamLoopOption } from '../lib/loopDuration'

describe('loop duration presets', () => {
  it('preserves complete clips and meets the requested minimum duration', () => {
    expect(iterationsForTargetDuration(180, 3600)).toBe(20)
    expect(iterationsForTargetDuration(181, 3600)).toBe(20)
    expect(iterationsForTargetDuration(180, 10800)).toBe(60)
    expect(iterationsForTargetDuration(180, 36000)).toBe(200)
    expect(iterationsForTargetDuration(10000, 3600)).toBe(1)
  })

  it('does not calculate a target with unavailable or invalid durations', () => {
    for (const duration of [0, -1, NaN, Infinity]) {
      expect(iterationsForTargetDuration(duration, 3600)).toBeNull()
      expect(iterationsForTargetDuration(180, duration)).toBeNull()
    }
    expect(iterationsForTargetDuration(0.000001, 36000)).toBeNull()
  })

  it('never emits FFmpeg infinite looping or invalid counts', () => {
    for (const invalid of [0, -1, 1.5, NaN, Infinity, '3', null, MAX_LOOP_ITERATIONS + 1]) {
      expect(isValidLoopIterations(invalid)).toBe(false)
      expect(() => streamLoopOption(invalid)).toThrow()
    }
    expect(streamLoopOption(1)).toBe('-stream_loop 0')
    expect(streamLoopOption(3)).toBe('-stream_loop 2')
    expect(isValidLoopIterations(MAX_LOOP_ITERATIONS)).toBe(true)
  })
})
