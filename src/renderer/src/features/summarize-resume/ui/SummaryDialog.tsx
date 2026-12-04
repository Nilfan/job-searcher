import { useEffect, useState } from 'react'
import type { ResumeSummaryInfo, ResumeSummaryResult } from '@contract/types'
import { useAiBusy } from '@/entities/ai-activity'
import { findModel, highestEffort, suggestStrongModel, useChatSettings, useModels } from '@/entities/codex-model'
import { cancelSummary, summarizeResume } from '@/entities/profile'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'

/**
 * Plan 9.1: the dialog before "Create summary": what the task is and what is sent, the model and effort (the app's
 * own by default; a stronger one is only offered, never switched to by itself), the confirmation to replace an
 * existing summary, then progress with Stop. Nothing is sent before Start. A failure or Stop keeps the earlier summary
 * and is shown here; success closes the dialog.
 */
export function SummaryDialog(props: {
  open: boolean
  onClose(): void
  /** The saved summary that a new one replaces; null = none. */
  saved: ResumeSummaryInfo | null
  /** The page holds unsaved edits of the summary: they are lost too. */
  draftDirty: boolean
  /** Length of the saved resume that is sent. */
  resumeChars: number
  onDone(result: ResumeSummaryResult): void
}) {
  const { t, locale } = useI18n()
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const ai = useAiBusy('resume_summary')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [replace, setReplace] = useState(false)
  const [running, setRunning] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const ref = useModalDialog(props.open, {
    busy: running,
    // Opens with the app's own model and effort: no silent change of the model.
    onOpen: () => {
      setModel(settings.model ?? '')
      setEffort(settings.reasoningEffort ?? '')
      setReplace(false)
      setError(null)
    }
  })

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  const current = findModel(models, model || null)
  const strong = suggestStrongModel(models)
  const strongEffort = highestEffort(strong)
  const strongDiffers = strong && (strong.slug !== model || (strongEffort ?? '') !== effort)
  const mustConfirm = props.saved !== null
  const canStart = !running && !ai.blocked && (!mustConfirm || replace)

  async function start() {
    if (!canStart) return
    setError(null)
    setRunning(true)
    setStartedAt(Date.now())
    setNow(Date.now())
    try {
      const result = await summarizeResume({ model: model || null, effort: effort || null })
      props.onDone(result)
      props.onClose()
    } catch (e) {
      // The earlier summary stays; the dialog stays open to retry or close.
      setError(t('summary.failed', { text: translateError(t, e, locale) }))
    } finally {
      setRunning(false)
    }
  }

  return (
    <dialog
      ref={ref}
      className="settings confirm-dialog fill-dialog"
      aria-labelledby="summary-dialog-title"
      onClose={ownClose(props.onClose)}
    >
      <h3 id="summary-dialog-title">{t('summary.dialog.title')}</h3>
      <p className="small">{t('summary.dialog.what')}</p>
      <p className="muted small">{t('summary.dialog.sent', { n: props.resumeChars.toLocaleString(locale) })}</p>

      <div className="picker fill-model">
        <label>
          {t('models.model')}
          <select
            value={model}
            disabled={running || models.length === 0}
            onChange={(e) => {
              setModel(e.target.value)
              setEffort('')
            }}
          >
            <option value="">{t('models.default')}</option>
            {models.map((m) => (
              <option key={m.slug} value={m.slug} title={m.description}>
                {m.displayName}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('models.effort')}
          <select value={effort} disabled={running || !current} onChange={(e) => setEffort(e.target.value)}>
            <option value="">{t('models.effortDefault')}</option>
            {current?.efforts.map((e) => (
              <option key={e.effort} value={e.effort} title={e.description}>
                {e.effort}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">{t('summary.dialog.stronger')}</p>
      {strong && strongDiffers && (
        <div className="toolbar">
          <button
            className="small"
            disabled={running}
            onClick={() => {
              setModel(strong.slug)
              setEffort(strongEffort ?? '')
            }}
          >
            {t('summary.dialog.useStronger', { model: strong.displayName, effort: strongEffort ?? '—' })}
          </button>
        </div>
      )}

      {mustConfirm && props.saved && (
        <div className="warn-box small">
          {t('summary.dialog.replace', { n: props.saved.text.length.toLocaleString(locale) })}
          {props.saved.editedAt && ` ${t('summary.dialog.replaceEdited')}`}
          {props.draftDirty && ` ${t('summary.dialog.replaceDraft')}`}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={replace}
              disabled={running}
              onChange={(e) => setReplace(e.target.checked)}
            />
            {t('summary.dialog.replaceConfirm')}
          </label>
        </div>
      )}
      <p className="muted small">{t('summary.dialog.keptOnError')}</p>

      {running && (
        <div className="ok-box small" role="status">
          <span className="spinner" aria-hidden="true" />{' '}
          {t('summary.dialog.running', { s: Math.max(0, Math.round((now - startedAt) / 1000)) })}
        </div>
      )}
      {error && (
        <div className="error-box small" role="alert">
          {error}
        </div>
      )}

      <div className="toolbar end">
        {running ? (
          <button onClick={() => void cancelSummary()}>{t('summary.dialog.cancelRun')}</button>
        ) : (
          <button autoFocus onClick={props.onClose}>
            {error ? t('summary.dialog.close') : t('prefs.cancel')}
          </button>
        )}
        <button className="primary" disabled={!canStart} title={ai.reason} onClick={() => void start()}>
          {t('summary.dialog.start')}
        </button>
      </div>
    </dialog>
  )
}
