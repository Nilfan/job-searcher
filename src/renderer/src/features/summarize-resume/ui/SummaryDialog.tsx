import { useEffect, useState } from 'react'
import type { ResumeSummaryInfo, ResumeSummaryResult } from '@contract/types'
import { useAiBusy } from '@/entities/ai-activity'
import type { AiProvider } from '@contract/types'
import { claudeDefaults, useAccountOptions, useAiProvider } from '@/entities/ai-provider'
import { highestEffort, suggestStrongModel, useChatSettings, useModels } from '@/entities/codex-model'
import { cancelSummary, summarizeResume } from '@/entities/profile'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { AccountModelSelect, ownClose, useModalDialog, type AccountChoice } from '@/shared/ui'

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
  const provider = useAiProvider()
  const accounts = useAccountOptions({ ready: signedIn, models })
  /** Plan 8.2: the account of this summary, with its own model and effort. */
  const [choice, setChoice] = useState<AccountChoice>({ provider: 'openai', model: null, effort: null })
  /** An account's own saved model and effort: no silent change of the model. */
  const appFor = (p: AiProvider) =>
    p === 'claude'
      ? claudeDefaults('app', provider.claudeSettings)
      : { model: settings.model, effort: settings.reasoningEffort }
  const [replace, setReplace] = useState(false)
  const [running, setRunning] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const ref = useModalDialog(props.open, {
    busy: running,
    // Opens with the app's own model and effort: no silent change of the model.
    onOpen: () => {
      const p = provider.provider ?? 'openai'
      setChoice({ provider: p, ...appFor(p) })
      setReplace(false)
      setError(null)
    }
  })

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  // The stronger option of the chosen account: its first non-light model with the highest level, or Claude's Opus.
  const claudeChosen = choice.provider === 'claude'
  const openaiStrong = suggestStrongModel(models)
  const strong = claudeChosen
    ? { slug: 'opus', displayName: 'Opus', effort: 'max' }
    : openaiStrong && {
        slug: openaiStrong.slug,
        displayName: openaiStrong.displayName,
        effort: highestEffort(openaiStrong)
      }
  const strongDiffers = strong && (strong.slug !== choice.model || (strong.effort ?? null) !== choice.effort)
  const chosenReady = accounts.find((a) => a.id === choice.provider)?.ready ?? false
  const mustConfirm = props.saved !== null
  const canStart = !running && !ai.blocked && chosenReady && (!mustConfirm || replace)

  async function start() {
    if (!canStart) return
    setError(null)
    setRunning(true)
    setStartedAt(Date.now())
    setNow(Date.now())
    try {
      const result = await summarizeResume(choice)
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
      <p className="muted small">
        {t('summary.dialog.sent', {
          n: props.resumeChars.toLocaleString(locale),
          provider: t(choice.provider === 'claude' ? 'provider.claude' : 'provider.openai')
        })}
      </p>

      <div className="picker fill-model">
        <AccountModelSelect
          variant="picker"
          accounts={accounts}
          value={choice}
          onChange={setChoice}
          defaultsFor={appFor}
          disabled={running}
        />
      </div>
      <p className="hint">{t('summary.dialog.stronger')}</p>
      {strong && strongDiffers && (
        <div className="toolbar">
          <button
            className="small"
            disabled={running}
            onClick={() => setChoice({ ...choice, model: strong.slug, effort: strong.effort ?? null })}
          >
            {t('summary.dialog.useStronger', { model: strong.displayName, effort: strong.effort ?? '—' })}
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
