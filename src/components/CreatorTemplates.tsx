import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Layers, Lock, Save, Trash2, Headphones } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { canUseCreatorTools, MAX_CREATOR_TRACKS, MAX_TEMPLATE_NAME, MAX_TEMPLATES, MAX_AUDIO_TARGET_SECONDS } from '@/types/creator'
import type {
  CreatorAudioFormat, CreatorAudioJobDraft, CreatorErrorCode, CreatorJobDraft, CreatorResult, CreatorSettings, CreatorTemplate, ProAccess
} from '@/types/creator'

interface Props {
  current: CreatorSettings
  onLoad: (template: CreatorTemplate) => void
  onQueue: (jobs: (CreatorJobDraft | CreatorAudioJobDraft)[]) => void
}

const filename = (path: string) => path.split(/[/\\]/).pop() || path

export function CreatorTemplates({ current, onLoad, onQueue }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [access, setAccess] = useState<ProAccess | null>(null)
  const [templates, setTemplates] = useState<CreatorTemplate[]>([])
  const [name, setName] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [selectedFiles, setSelectedFiles] = useState<string[]>([])
  const [groupSize, setGroupSize] = useState(1)
  const [audioMinutes, setAudioMinutes] = useState(60)
  const [audioFormat, setAudioFormat] = useState<CreatorAudioFormat>('mp3')
  const [audioQueued, setAudioQueued] = useState(false)
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const [error, setError] = useState<CreatorErrorCode | null>(null)
  const [queuedCount, setQueuedCount] = useState(0)
  const selected = templates.find(item => item.id === selectedId)

  useEffect(() => {
    if (!open) return
    let active = true
    setAccess(null)
    setError(null)
    void (async () => {
      try {
        const api = window.electronAPI
        const status = api?.getCreatorAccess ? await api.getCreatorAccess() : 'unavailable'
        if (!active) return
        setAccess(status)
        if (!canUseCreatorTools(status)) return
        const result = await api!.listCreatorTemplates()
        if (!active) return
        if (result.ok) {
          setTemplates(result.value)
          setSelectedId(id => result.value.some(item => item.id === id) ? id : (result.value[0]?.id ?? ''))
        } else setError(result.error)
      } catch {
        if (active) setAccess('unavailable')
      }
    })()
    return () => { active = false }
  }, [open])

  async function run(action: () => Promise<void>) {
    if (pendingRef.current) return
    pendingRef.current = true
    setPending(true)
    setError(null)
    setQueuedCount(0)
    try {
      await action()
    } catch {
      setError('storageError')
    } finally {
      pendingRef.current = false
      setPending(false)
    }
  }

  function accept<T>(result: CreatorResult<T>): T | undefined {
    if (result.ok) return result.value
    if (result.error === 'notEntitled') setAccess('unavailable')
    setError(result.error)
    return undefined
  }

  function chooseTemplate(id: string) {
    setSelectedId(id)
    setSelectedFiles([])
    setQueuedCount(0)
    setError(null)
  }

  const validGroup = Number.isInteger(groupSize) && groupSize >= 1 && groupSize <= MAX_CREATOR_TRACKS
  const videoCount = validGroup ? Math.ceil(selectedFiles.length / groupSize) : 0
  const enabled = access !== null && canUseCreatorTools(access)
  const validName = name.trim().length > 0 && name.trim().length <= MAX_TEMPLATE_NAME
  const validAudio = current.audioPaths.length > 0 && current.audioPaths.length <= MAX_CREATOR_TRACKS &&
    Number.isInteger(audioMinutes) && audioMinutes >= 1 && audioMinutes * 60 <= MAX_AUDIO_TARGET_SECONDS

  return (
    <section className="rounded-lg border border-slate-700 bg-slate-800/30" data-testid="creator-templates">
      <button
        type="button"
        data-testid="creator-toggle"
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium text-slate-200"
        aria-expanded={open} disabled={pending}
        onClick={() => setOpen(value => !value)}
      >
        <Layers className="size-4 text-emerald-400" />
        <span className="flex-1">{t('creator.title')}</span>
        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">Pro</span>
        {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
      </button>
      {open && (
        <div className="space-y-4 border-t border-slate-700 p-4">
          {access === null ? <p role="status" className="text-sm text-slate-400">{t('creator.checking')}</p>
            : !enabled ? (
              <div className="space-y-2" data-testid="creator-locked">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                  <Lock className="size-4 text-amber-300" />{t('creator.lockedTitle')}
                </div>
                <p className="text-sm text-slate-400">{t('creator.lockedDescription')}</p>
                <p className="text-sm text-slate-400">{t('creator.audio.lockedHint')}</p>
              </div>
            ) : (
              <>
                {access === 'preview' && (
                  <p className="rounded bg-amber-500/10 p-2 text-xs text-amber-300">{t('creator.preview')}</p>
                )}
                <div className="space-y-2 rounded-md border border-slate-700 p-3">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Headphones className="size-4 text-amber-300" />{t('creator.audio.title')}
                  </h3>
                  <p className="text-xs text-slate-400">{t('creator.audio.description')}</p>
                  <p className="text-xs text-slate-300">{t('creator.audio.tracks', { count: current.audioPaths.length })}</p>
                  <div className="flex flex-wrap gap-2">
                    {[60, 180, 600].map(minutes => (
                      <Button key={minutes} size="sm" variant="outline" type="button"
                        data-testid={`creator-audio-${minutes}m`} aria-pressed={audioMinutes === minutes}
                        disabled={pending} className={audioMinutes === minutes ? 'border-emerald-500 bg-emerald-950 text-white' : 'border-slate-600 bg-slate-800 text-white'}
                        onClick={() => { setAudioMinutes(minutes); setAudioQueued(false) }}>
                        {t('loopPresets.hours', { count: minutes / 60 })}
                      </Button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="creator-audio-minutes" className="text-xs text-slate-300">{t('creator.audio.minutes')}</label>
                      <Input id="creator-audio-minutes" data-testid="creator-audio-minutes" type="number" step={1}
                        min={1} max={MAX_AUDIO_TARGET_SECONDS / 60} value={audioMinutes} disabled={pending}
                        className="bg-slate-900 border-slate-700 text-white"
                        onChange={event => { setAudioMinutes(Number(event.target.value)); setAudioQueued(false) }} />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="creator-audio-format" className="text-xs text-slate-300">{t('creator.audio.format')}</label>
                      <select id="creator-audio-format" data-testid="creator-audio-format" value={audioFormat} disabled={pending}
                        className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
                        onChange={event => { setAudioFormat(event.target.value === 'm4a' ? 'm4a' : 'mp3'); setAudioQueued(false) }}>
                        <option value="mp3">MP3</option>
                        <option value="m4a">M4A (AAC)</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">{t('creator.audio.outputHint')}</p>
                  <Button type="button" data-testid="creator-audio-queue" disabled={!validAudio || pending}
                    className="w-full bg-emerald-700 text-white" onClick={() => {
                      setError(null)
                      onQueue([{
                        type: 'creator-audio',
                        name: t('creator.audio.jobName', { minutes: audioMinutes, format: audioFormat.toUpperCase() }),
                        params: { audioPath: [...current.audioPaths], targetSeconds: audioMinutes * 60, outputFormat: audioFormat }
                      }])
                      setAudioQueued(true)
                    }}>
                    {t('creator.audio.queue')}
                  </Button>
                  {audioQueued && <p role="status" className="text-xs text-emerald-300">{t('creator.audio.queued')}</p>}
                </div>
                <div className="space-y-2">
                  <label htmlFor="creator-template-name" className="text-sm text-slate-200">{t('creator.saveCurrent')}</label>
                  <Input id="creator-template-name" data-testid="creator-name" value={name} maxLength={MAX_TEMPLATE_NAME}
                    placeholder={t('creator.namePlaceholder')} onChange={event => setName(event.target.value)}
                    disabled={pending} className="bg-slate-900 border-slate-700 text-white" />
                  <Button type="button" data-testid="creator-save" className="w-full bg-slate-700 text-white"
                    disabled={pending || !validName || templates.length >= MAX_TEMPLATES}
                    onClick={() => void run(async () => {
                      const records = accept(await window.electronAPI!.saveCreatorTemplate({ ...current, name }))
                      if (!records) return
                      setTemplates(records)
                      setName('')
                      chooseTemplate(records[0]?.id ?? '')
                      setError(null)
                    })}>
                    <Save className="size-4" />{t('creator.saveTemplate')}
                  </Button>
                  <p className="text-xs text-slate-400">{t('creator.saveHint')}</p>
                </div>

                {templates.length > 0 && (
                  <div className="space-y-3 border-t border-slate-700 pt-4">
                    <label htmlFor="creator-template-select" className="text-sm text-slate-200">{t('creator.savedTemplates')}</label>
                    <select id="creator-template-select" data-testid="creator-select" value={selectedId}
                      disabled={pending} onChange={event => chooseTemplate(event.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">
                      {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    {selected && <>
                      <p className="text-xs text-slate-400">
                        {t('creator.templateSummary', { count: selected.audioPaths.length, cover: selected.imagePath ? filename(selected.imagePath) : t('creator.noCover') })}
                      </p>
                      <div className="flex gap-2">
                        <Button type="button" data-testid="creator-load" size="sm" variant="outline" disabled={pending}
                          className="flex-1 border-slate-600 bg-slate-800 text-white"
                          onClick={() => void run(async () => {
                            const template = accept(await window.electronAPI!.loadCreatorTemplate(selected.id))
                            if (template) onLoad(template)
                          })}>
                          {t('creator.loadTemplate')}
                        </Button>
                        <Button type="button" data-testid="creator-delete" size="sm" variant="ghost" disabled={pending}
                          className="text-red-300" aria-label={t('creator.deleteTemplate')}
                          onClick={() => {
                            if (!window.confirm(t('creator.confirmDelete', { name: selected.name }))) return
                            void run(async () => {
                              const records = accept(await window.electronAPI!.removeCreatorTemplate(selected.id))
                              if (!records) return
                              setTemplates(records)
                              chooseTemplate(records[0]?.id ?? '')
                            })
                          }}>
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                      <p className="text-xs text-slate-400">{t('creator.loadHint')}</p>
                      <div className="space-y-2 border-t border-slate-700 pt-3">
                        <h3 className="text-sm font-semibold text-slate-200">{t('creator.batchTitle')}</h3>
                        <p className="text-xs text-slate-400">{t('creator.batchHint')}</p>
                        <Button type="button" data-testid="creator-pick-tracks" className="w-full bg-slate-700 text-white"
                          disabled={pending}
                          onClick={() => void run(async () => {
                            const result = await window.electronAPI!.openFileDialog('audio', true)
                            if (!result) return
                            const files = [...new Set(Array.isArray(result) ? result : [result])]
                            if (files.length > MAX_CREATOR_TRACKS) { setError('limitReached'); return }
                            setSelectedFiles(files)
                          })}>
                          {t('creator.chooseTracks')}
                        </Button>
                        {selectedFiles.length > 0 && (
                          <>
                            <div className="max-h-28 overflow-y-auto rounded-md bg-slate-900 p-2 text-xs text-slate-300"
                              data-testid="creator-batch-preview">
                              {selectedFiles.map(file => <div key={file} className="truncate" title={filename(file)}>{filename(file)}</div>)}
                            </div>
                            <label htmlFor="creator-group-size" className="text-xs text-slate-300">{t('creator.tracksPerVideo')}</label>
                            <Input id="creator-group-size" data-testid="creator-group-size" type="number" min={1} max={MAX_CREATOR_TRACKS} step={1}
                              disabled={pending} value={groupSize} onChange={event => setGroupSize(Number(event.target.value))}
                              className="bg-slate-900 border-slate-700 text-white" />
                            <p className="text-xs text-slate-400">{t('creator.batchCount', { tracks: selectedFiles.length, count: videoCount })}</p>
                            <Button type="button" data-testid="creator-queue" className="w-full bg-emerald-700 text-white"
                              disabled={pending || !validGroup}
                              onClick={() => void run(async () => {
                                const jobs = accept(await window.electronAPI!.prepareCreatorBatch(selected.id, selectedFiles, groupSize))
                                if (!jobs?.length) return
                                onQueue(jobs)
                                setQueuedCount(jobs.length)
                                setSelectedFiles([])
                              })}>
                              {t('creator.queueVideos', { count: videoCount })}
                            </Button>
                          </>
                        )}
                        {queuedCount > 0 && <p role="status" className="text-sm text-emerald-300">{t('creator.batchQueued', { count: queuedCount })}</p>}
                      </div>
                    </>}
                  </div>
                )}
              </>
            )}
          {error && <p role="alert" className="text-sm text-red-300">{t(`creator.errors.${error}`)}</p>}
        </div>
      )}
    </section>
  )
}
