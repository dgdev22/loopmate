/** Exact target duration is deliberately bounded to 12 hours per export. */
export const MAX_PLAYLIST_SECONDS = 12 * 60 * 60
export type PlaylistLengthMode = 'original' | '1h' | '3h' | '10h' | 'custom'
export type PlaylistLength = { mode: PlaylistLengthMode; minutes: string }

export function isValidPlaylistTarget(seconds: unknown): seconds is number {
  return typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds > 0 && seconds <= MAX_PLAYLIST_SECONDS
}

/** undefined = original length; null = invalid custom input. */
export function playlistTarget(length: PlaylistLength): number | null | undefined {
  if (length.mode === 'original') return undefined
  if (length.mode === '1h') return 3600
  if (length.mode === '3h') return 10800
  if (length.mode === '10h') return 36000
  if (length.mode !== 'custom' || !length.minutes.trim()) return null
  const minutes = Number(length.minutes)
  const seconds = Math.round(minutes * 60)
  return Number.isFinite(minutes) && minutes > 0 && minutes <= MAX_PLAYLIST_SECONDS / 60 && isValidPlaylistTarget(seconds) ? seconds : null
}
