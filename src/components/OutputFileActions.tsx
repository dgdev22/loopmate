import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function OutputFileActions({ outputFile }: { outputFile: string }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState<string | null>(null)

  const handleAction = async (action: 'openFile' | 'revealFile') => {
    setBusy(true)
    setErrorKey(null)
    const failureKey = action === 'openFile' ? 'errors.openFileFailed' : 'errors.revealFileFailed'
    try {
      const result = await window.electronAPI?.[action]?.(outputFile)
      if (!result?.success) {
        setErrorKey(result?.error === 'not-found' ? 'errors.outputFileMissing' : failureKey)
      }
    } catch {
      setErrorKey(failureKey)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2 space-y-2 min-w-0" aria-busy={busy}>
      <p className="text-xs text-slate-400 break-all" title={outputFile}>
        <span className="text-slate-500">{t('job.savedLocation')}: </span>
        {outputFile}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-8 text-xs text-emerald-400"
          disabled={busy} onClick={() => handleAction('openFile')}>
          <ExternalLink className="w-3 h-3 mr-1" aria-hidden="true" />
          {t('buttons.openFile')}
        </Button>
        <Button size="sm" variant="ghost" className="h-8 text-xs text-slate-300"
          disabled={busy} onClick={() => handleAction('revealFile')}>
          <FolderOpen className="w-3 h-3 mr-1" aria-hidden="true" />
          {t('buttons.showInFolder')}
        </Button>
      </div>
      {errorKey && <p role="alert" className="text-xs text-red-400">{t(errorKey)}</p>}
    </div>
  )
}
