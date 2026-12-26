import { useTranslation } from 'react-i18next'
import { Clock, Repeat } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { formatTimestamp } from '@/lib/timestampUtils'
import { playlistTarget, type PlaylistLength, type PlaylistLengthMode } from '@/lib/playlistLength'

type Props = {
  value: PlaylistLength
  onChange: (value: PlaylistLength) => void
  sourceSeconds: number | null
  loading: boolean
  trackCount: number
  gapSeconds: number
}

export function PlaylistLengthPicker({ value, onChange, sourceSeconds, loading, trackCount, gapSeconds }: Props) {
  const { t } = useTranslation()
  const target = playlistTarget(value)
  const modes: { id: PlaylistLengthMode; text: string }[] = [
    { id: 'original', text: t('playlist.original') },
    { id: '1h', text: t('playlist.hours', { count: 1 }) },
    { id: '3h', text: t('playlist.hours', { count: 3 }) },
    { id: '10h', text: t('playlist.hours', { count: 10 }) },
    { id: 'custom', text: t('playlist.custom') }
  ]
  const cycle = sourceSeconds === null ? null : sourceSeconds + gapSeconds * (target === undefined ? Math.max(0, trackCount - 1) : trackCount)
  const length = target === undefined ? cycle : target

  return (
    <section data-testid="playlist-length" className="space-y-3 p-4 rounded-xl bg-slate-950/60 border border-emerald-800/60">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="text-sm font-semibold flex items-center gap-2 text-emerald-300"><Clock className="w-4 h-4" />{t('playlist.length')}</h3>
        {trackCount > 0 && (
          <span className="text-xs text-slate-400" data-testid="playlist-source-duration">
            {t('playlist.source')}: {loading ? t('common.loading') : (sourceSeconds === null ? '—' : formatTimestamp(sourceSeconds))}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-3 gap-2" role="group" aria-label={t('playlist.length')}>
        {modes.map(mode => (
          <button key={mode.id} type="button" aria-pressed={value.mode === mode.id} data-testid={'playlist-length-' + mode.id}
            onClick={() => onChange({ ...value, mode: mode.id })}
            className={`px-3 py-2 rounded-md text-sm border transition-colors min-w-0 ${value.mode === mode.id ? 'bg-emerald-600 border-emerald-500 text-white font-semibold' : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-emerald-500/50'}`}>{mode.text}</button>
        ))}
      </div>
      {value.mode === 'custom' && (
        <label className="flex items-center gap-3 text-sm text-slate-300">
          <span>{t('playlist.customMinutes')}</span>
          <Input data-testid="playlist-custom-minutes" type="number" min={1 / 60} max="720" step="any" value={value.minutes}
            aria-invalid={target === null} onChange={event => onChange({ ...value, minutes: event.target.value })} className="max-w-28 bg-slate-900 border-slate-600" />
        </label>
      )}
      {target === null && <p role="alert" className="text-sm text-red-400">{t('playlist.invalidLength')}</p>}
      {length !== null && (
        <div className="flex items-center justify-between flex-wrap gap-2 border-t border-slate-800 pt-3">
          <span className="text-sm text-slate-300">{t('playlist.outputLength')}</span>
          <strong data-testid="playlist-output-duration" className="text-xl tabular-nums text-emerald-300">{formatTimestamp(length)}</strong>
        </div>
      )}
      {typeof target === 'number' && (
        <div className="flex gap-2 text-xs text-slate-400">
          <Repeat className="w-4 h-4 shrink-0 text-emerald-400" />
          <div>
            {t('playlist.repeatNote')}
            {cycle !== null && cycle > 0 && <p className="mt-1 font-medium text-emerald-400">{t('playlist.cycles', { count: Math.ceil(target / cycle) })}</p>}
          </div>
        </div>
      )}
    </section>
  )
}
