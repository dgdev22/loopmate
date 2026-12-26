/** Shared range validation for the renderer and the main-process encoder. */
export function isValidTrimRange(start: number, end: number, duration: number): boolean {
  return Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(duration)
    && start >= 0 && end > start && end <= duration
}
