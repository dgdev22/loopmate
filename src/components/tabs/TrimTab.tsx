import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Scissors, FileVideo } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { FileDropZone } from '@/components/FileDropZone'
import { isValidTrimRange } from '@/lib/trimRange'

type Props = {
  active?: boolean
  extensions: string[]
  onQueue: (file: string, start: number, end: number) => void
}

export function TrimTab({ active = true, extensions, onQueue }: Props) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<{ path: string } | null>(null)
  const [duration, setDuration] = useState<number | null>(null)
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('')
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const from = Number(start)
  const to = Number(end)
  const valid = duration !== null && start.trim() !== '' && end.trim() !== '' && isValidTrimRange(from, to, duration)

  function select(path: string | null) {
    setDuration(null)
    setStart('0')
    setEnd('')
    setFailed(false)
    setLoading(path !== null)
    setSelection(path ? { path } : null)
  }

  useEffect(() => {
    if (!selection) return
    const file = selection.path
    let active = true
    async function load() {
      try {
        const seconds = await window.electronAPI?.getTrimDuration(file)
        if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) throw new Error('Invalid duration')
        if (active) {
          setDuration(seconds)
          setEnd(String(seconds))
        }
      } catch {
        if (active) setFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [selection])

  async function open() {
    try {
      const selected = await window.electronAPI?.openFileDialog('video')
      const file = Array.isArray(selected) ? selected[0] : selected
      if (file) select(file)
    } catch {
      select(null)
      setFailed(true)
    }
  }

  useEffect(() => {
    if (!active) return
    function shortcuts(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) return
      if (event.key === 'o') {
        event.preventDefault()
        void open()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        if (selection && valid && !loading) onQueue(selection.path, from, to)
      }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  })

  const seconds = (value: number) => t('trim.secondsValue', { value: Number(value.toFixed(3)) })

  return (
    <Card data-testid="tab-trim" className="bg-slate-900 border-slate-800 text-slate-50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-cyan-400"><Scissors className="w-5 h-5" />{t('trim.title')}</CardTitle>
        <CardDescription className="text-slate-400">{t('trim.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <FileDropZone
          label={t('trim.select')}
          acceptedExtensions={extensions}
          currentFile={selection?.path ?? null}
          onFileSelect={select}
          onManualClick={open}
          icon={<FileVideo className="w-8 h-8" />}
          colorClass="border-blue-500"
        />
        {selection && (
          <Button variant="ghost" size="sm" onClick={() => select(null)} className="text-slate-300">{t('buttons.remove')}</Button>
        )}
        {loading && <p role="status" className="text-sm text-slate-400">{t('common.loading')}</p>}
        {failed && <p role="alert" className="text-sm text-red-400">{t('trim.readError')}</p>}
        {duration !== null && (
          <div className="space-y-4 rounded-lg border border-slate-700 bg-slate-950/50 p-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm text-slate-300">{t('trim.originalDuration')}: <strong>{seconds(duration)}</strong></p>
              <Button variant="ghost" size="sm" onClick={() => { setStart('0'); setEnd(String(duration)) }}>{t('trim.reset')}</Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-2 min-w-0 text-sm text-slate-300">
                <span>{t('trim.start')}</span>
                <Input type="number" min={0} max={duration} step="any" value={start} onChange={e => setStart(e.target.value)} aria-invalid={!valid} data-testid="trim-start" className="bg-slate-900 border-slate-600" />
              </label>
              <label className="space-y-2 min-w-0 text-sm text-slate-300">
                <span>{t('trim.end')}</span>
                <Input type="number" min={0} max={duration} step="any" value={end} onChange={e => setEnd(e.target.value)} aria-invalid={!valid} data-testid="trim-end" className="bg-slate-900 border-slate-600" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="range" min={0} max={duration} step="any" aria-label={t('trim.start')}
                value={Math.min(duration, Math.max(0, Number.isFinite(from) ? from : 0))}
                onChange={e => setStart(String(Math.min(duration, Number(Number(e.target.value).toFixed(3)))))}
                className="w-full accent-cyan-500" />
              <input type="range" min={0} max={duration} step="any" aria-label={t('trim.end')}
                value={Math.min(duration, Math.max(0, Number.isFinite(to) ? to : duration))}
                onChange={e => setEnd(String(Math.min(duration, Number(Number(e.target.value).toFixed(3)))))}
                className="w-full accent-cyan-500" />
            </div>
            <div aria-hidden="true" className="relative h-4 overflow-hidden rounded-full bg-slate-700">
              {valid && <div className="absolute h-full bg-cyan-500 rounded-sm" style={{ left: `${from / duration * 100}%`, width: `${(to - from) / duration * 100}%` }} />}
            </div>
            {valid ? (
              <p className="text-sm font-medium text-cyan-300" data-testid="trim-result-duration" aria-live="polite">{t('trim.resultDuration')}: {seconds(to - from)}</p>
            ) : <p role="alert" className="text-sm text-red-400">{t('trim.invalidRange')}</p>}
          </div>
        )}
        <p className="text-xs text-slate-400">{t('trim.saveNote')}</p>
        <Button data-testid="trim-submit" className="w-full bg-cyan-600 hover:bg-cyan-700 text-white" disabled={!selection || !valid || loading} onClick={() => {
          if (selection && valid) onQueue(selection.path, from, to)
        }}><Scissors className="w-4 h-4 mr-2" />{t('buttons.addToQueue')}</Button>
      </CardContent>
    </Card>
  )
}
