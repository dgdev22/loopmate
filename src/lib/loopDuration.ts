// FFmpeg's stream_loop argument is a signed 32-bit integer.
export const MAX_LOOP_ITERATIONS = 2_147_483_647

export function isValidLoopIterations(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= 1 && value <= MAX_LOOP_ITERATIONS
}

/** Repeat whole clips until the target is reached, without truncating a clip. */
export function iterationsForTargetDuration(sourceSeconds: number, targetSeconds: number): number | null {
  if (!Number.isFinite(sourceSeconds) || sourceSeconds <= 0
      || !Number.isFinite(targetSeconds) || targetSeconds <= 0) return null
  const iterations = Math.ceil(targetSeconds / sourceSeconds)
  return isValidLoopIterations(iterations) ? iterations : null
}

/** Never allow zero repeats to become FFmpeg's infinite-loop flag (-1). */
export function streamLoopOption(iterations: unknown): string {
  if (!isValidLoopIterations(iterations)) {
    throw new Error('Loop iterations must be a positive integer within the supported range.')
  }
  return `-stream_loop ${iterations - 1}`
}
