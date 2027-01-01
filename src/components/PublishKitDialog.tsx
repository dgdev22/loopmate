import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, FileDown, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { canUseCreatorTools } from '@/types/creator'
import type { CreatorErrorCode, ProAccess } from '@/types/creator'
import {
  chaptersNeedReview, combinePublishDescription, initialPublishDraft, MAX_PUBLISH_DESCRIPTION_BYTES,
  MAX_PUBLISH_TITLE, utf8Length, validatePublishDraft
} from '@/lib/publishKit'
import type { PublishDraft, PublishFormat, PublishVideo } from '@/lib/publishKit'

interface Props {
  video: PublishVideo
  onClose: () => void
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    const field = document.createElement('textarea')
    field.value = text
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.appendChild(field)
    field.select()
    try {
      if (!document.execCommand('copy')) throw new Error('Clipboard unavailable')
    } finally { field.remove() }
  }
}

const fieldClass = 'w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-sm text-slate-100'

export function PublishKitDialog({ video, onClose }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<PublishDraft>(() => initialPublishDraft(video))
  const [access, setAccess] = useState<ProAccess | null>(null)
  const [duration, setDuration] = useState<number>()
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const [error, setError] = useState<CreatorErrorCode | 'copyFailed' | null>(null)
  const [status, setStatus] = useState<{ type: 'copied' } | { type: 'saved'; file: string } | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = window.electronAPI
        const resolvedAccess = api?.getCreatorAccess ? await api.getCreatorAccess() : 'unavailable'
        if (!active) return
        setAccess(resolvedAccess)
        if (!canUseCreatorTools(resolvedAccess)) return
        try {
          const seconds = await api?.getVideoDuration?.(video.outputFile)
          if (active && typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) setDuration(seconds)
        } catch { /* Chapter review is still useful when a file has moved. */ }
      } catch { if (active) setAccess('unavailable') }
    })()
    return () => { active = false }
  }, [video.outputFile])

  const validation = validatePublishDraft(draft)
  const descriptionBytes = utf8Length(combinePublishDescription(draft.description, draft.chapters))
  const allowed = access !== null && canUseCreatorTools(access)
  const warning = chaptersNeedReview(draft.chapters, duration)

  function update<K extends keyof PublishDraft>(key: K, value: PublishDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }))
    setStatus(null)
    setError(null)
  }

  function fail(code: CreatorErrorCode) {
    if (code === 'notEntitled') setAccess('unavailable')
    if (code !== 'cancelled') setError(code)
  }

  async function run(task: () => Promise<void>) {
    if (pendingRef.current || !allowed || !validation.ok) return
    pendingRef.current = true
    setPending(true)
    setError(null)
    setStatus(null)
    try { await task() }
    catch { setError('storageError') }
    finally { pendingRef.current = false; setPending(false) }
  }

  function exportFile(format: PublishFormat) {
    void run(async () => {
      const api = window.electronAPI
      if (!api?.exportCreatorPublish) { setError('storageError'); return }
      const result = await api.exportCreatorPublish(draft, format)
      if (!result.ok) { fail(result.error); return }
      setStatus({ type: 'saved', file: result.value.split(/[/\\]/).pop() || result.value })
    })
  }

  function copyField(field: 'title' | 'description') {
    void run(async () => {
      const api = window.electronAPI
      if (!api?.prepareCreatorPublish) { setError('storageError'); return }
      const result = await api.prepareCreatorPublish(draft)
      if (!result.ok) { fail(result.error); return }
      try {
        await copyText(result.value[field])
        setStatus({ type: 'copied' })
      } catch { setError('copyFailed') }
    })
  }

  const filename = video.outputFile.split(/[/\\]/).pop() || video.name
  return (
    <Dialog open onOpenChange={open => { if (!open && !pendingRef.current) onClose() }}>
      <DialogContent data-testid="publish-dialog" className="max-w-2xl max-h-[90vh] overflow-y-auto border-slate-700 bg-slate-900 text-slate-100">
        <DialogTitle className="pr-5">{t('publish.title')} <span className="ml-2 text-xs text-amber-300">Pro</span></DialogTitle>
        <DialogDescription className="text-slate-400">{t('publish.intro')}</DialogDescription>
        <p className="truncate text-xs text-slate-400" title={filename}>{filename}</p>
        {access === null ? <p role="status" className="text-sm text-slate-400">{t('creator.checking')}</p>
          : !allowed ? (
            <div className="space-y-2 rounded-md border border-slate-700 p-4 text-sm" data-testid="publish-locked">
              <p className="flex items-center gap-2"><Lock className="size-4 text-amber-300" />{t('publish.locked')}</p>
              <p className="text-slate-400">{t('creator.lockedDescription')}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {access === 'preview' && <p className="rounded bg-amber-500/10 p-2 text-xs text-amber-300">{t('creator.preview')}</p>}
              <div className="space-y-1">
                <label htmlFor="publish-title" className="text-sm text-slate-200">{t('publish.videoTitle')}</label>
                <Input id="publish-title" data-testid="publish-title" value={draft.title} maxLength={200} disabled={pending}
                  className="border-slate-700 bg-slate-900 text-white"
                  onChange={e => update('title', e.target.value)} />
                <div className="text-right text-xs text-slate-400">{Array.from(draft.title).length}/{MAX_PUBLISH_TITLE}</div>
              </div>
              <div className="space-y-1">
                <label htmlFor="publish-description" className="text-sm text-slate-200">{t('publish.description')}</label>
                <textarea id="publish-description" data-testid="publish-description" rows={3} className={fieldClass}
                  value={draft.description} maxLength={MAX_PUBLISH_DESCRIPTION_BYTES} disabled={pending} onChange={e => update('description', e.target.value)} />
              </div>
              <div className="space-y-1">
                <label htmlFor="publish-chapters" className="text-sm text-slate-200">{t('publish.chapters')}</label>
                <textarea id="publish-chapters" data-testid="publish-chapters" rows={4} className={fieldClass}
                  value={draft.chapters} maxLength={MAX_PUBLISH_DESCRIPTION_BYTES} disabled={pending} onChange={e => update('chapters', e.target.value)} />
                <div className="flex items-start justify-between gap-2 text-xs text-slate-400">
                  <p>{t('publish.chaptersHint')}</p>
                  <span className="shrink-0 tabular-nums">{descriptionBytes}/{MAX_PUBLISH_DESCRIPTION_BYTES} B</span>
                </div>
                {warning && <p role="status" data-testid="publish-chapter-warning" className="text-xs text-amber-300">{t('publish.chapterWarning')}</p>}
              </div>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <div className="space-y-1">
                  <label htmlFor="publish-tags" className="text-sm text-slate-200">{t('publish.tags')}</label>
                  <Input id="publish-tags" data-testid="publish-tags" value={draft.tags} disabled={pending} maxLength={4096}
                    className="border-slate-700 bg-slate-900 text-white" onChange={e => update('tags', e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor="publish-privacy" className="text-sm text-slate-200">{t('publish.privacy')}</label>
                  <select id="publish-privacy" data-testid="publish-privacy" value={draft.privacyStatus} disabled={pending}
                    className={fieldClass} onChange={e => update('privacyStatus', e.target.value as PublishDraft['privacyStatus'])}>
                    {(['private', 'unlisted', 'public'] as const).map(privacy => (
                      <option key={privacy} value={privacy}>{t(`publish.${privacy}`)}</option>
                    ))}
                  </select>
                </div>
              </div>
              {!validation.ok && <p role="alert" className="text-xs text-red-300">{t(`publish.validation.${validation.issue}`)}</p>}
              <div className="grid grid-cols-2 gap-2">
                <Button data-testid="publish-copy-title" variant="outline" className="border-slate-600 bg-slate-800 text-white"
                  disabled={pending || !validation.ok} onClick={() => copyField('title')}><Copy className="size-4" />{t('publish.copyTitle')}</Button>
                <Button data-testid="publish-copy-description" variant="outline" className="border-slate-600 bg-slate-800 text-white"
                  disabled={pending || !validation.ok} onClick={() => copyField('description')}><Copy className="size-4" />{t('publish.copyDescription')}</Button>
                <Button data-testid="publish-save-txt" disabled={pending || !validation.ok}
                  className="bg-emerald-700 text-white" onClick={() => exportFile('txt')}><FileDown className="size-4" />{t('publish.exportText')}</Button>
                <Button data-testid="publish-save-json" disabled={pending || !validation.ok}
                  className="bg-emerald-700 text-white" onClick={() => exportFile('json')}><FileDown className="size-4" />{t('publish.exportJson')}</Button>
              </div>
            </div>
          )}
        {error && <p role="alert" className="text-sm text-red-300">{error === 'copyFailed' ? t('publish.copyFailed') : t(`creator.errors.${error}`)}</p>}
        {status && <p role="status" data-testid="publish-status" className="text-sm text-emerald-300">
          {status.type === 'copied' ? t('publish.copied') : t('publish.saved', { file: status.file })}
        </p>}
        <Button variant="ghost" className="text-slate-200" disabled={pending} onClick={onClose}>{t('common.close')}</Button>
      </DialogContent>
    </Dialog>
  )
}
