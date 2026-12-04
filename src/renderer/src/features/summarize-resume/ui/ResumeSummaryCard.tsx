import { useState } from 'react'
import type { ProfileData, ResumeSummaryResult } from '@contract/types'
import { useAiBusy } from '@/entities/ai-activity'
import { markSummaryCurrent } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { SummaryDialog } from './SummaryDialog'

/** Share of the summary in the full text, in whole percent (at least 1 for a non-empty summary). */
export const sharePct = (short: number, full: number) => (full > 0 ? Math.max(1, Math.round((short / full) * 100)) : 0)

/**
 * Plan 9.1: the resume summary under the resume on About me. "Create summary" opens a dialog (model, confirmation,
 * progress); the result is saved at once, apart from the full resume. Its text is part of the page draft and is
 * saved by the page's one Save, like the resume text. An outdated summary (the resume changed) is marked, with
 * "Update summary" and "Keep as current"; it is never rewritten by itself.
 */
export function ResumeSummaryCard(props: {
  profile: ProfileData
  /** The summary text being edited (the page draft). */
  draft: string
  onDraft(text: string): void
  /** The resume text has unsaved edits: the summary is made from the saved resume, so save first. */
  resumeDirty: boolean
  error?: string | null
  saving?: boolean
}) {
  const { t, locale } = useI18n()
  const { profile, draft } = props
  const saved = profile.resumeSummary
  const resume = profile.resume?.text ?? ''
  const ai = useAiBusy('resume_summary')
  const [dialog, setDialog] = useState(false)
  const [result, setResult] = useState<ResumeSummaryResult | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const blockedReason = !resume.trim()
    ? t('summary.needResume')
    : props.resumeDirty
      ? t('summary.saveResumeFirst')
      : ai.reason
  const draftDirty = draft.trim() !== (saved?.text ?? '')
  const shown = saved !== null || draft.trim() !== ''

  const meta = saved
    ? [
        saved.createdAt
          ? t('summary.made', {
              date: formatDateTime(saved.createdAt, locale),
              model: [saved.model ?? t('summary.madeDefault'), saved.effort].filter(Boolean).join(' · ')
            })
          : t('summary.handWritten'),
        saved.editedAt && t('summary.edited', { date: formatDateTime(saved.editedAt, locale) })
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  async function keepCurrent() {
    setMessage(null)
    try {
      await markSummaryCurrent()
    } catch (e) {
      setMessage(translateError(t, e, locale))
    }
  }

  return (
    <section className="resume-summary" aria-labelledby="resume-summary-title" id="profile-summary-card">
      <h4 id="resume-summary-title">{t('summary.title')}</h4>
      <p className="muted small">{t('summary.hint')}</p>

      {saved?.stale && (
        <div className="warn-box small" role="status">
          {t('summary.stale')}{' '}
          <button className="link small" title={t('summary.markCurrentHint')} onClick={() => void keepCurrent()}>
            {t('summary.markCurrent')}
          </button>
        </div>
      )}

      {shown ? (
        <>
          {meta && <div className="muted small">{meta}</div>}
          <textarea
            id="profile-summary"
            className="resume-editor"
            rows={12}
            value={draft}
            onChange={(e) => props.onDraft(e.target.value)}
            spellCheck={false}
            aria-label={t('summary.label')}
            aria-invalid={props.error ? true : undefined}
            aria-describedby={props.error ? 'profile-summary-error' : 'profile-summary-size'}
          />
          {props.error && (
            <small className="field-error" id="profile-summary-error">
              {props.error}
            </small>
          )}
          {saved && !draft.trim() && <p className="muted small">{t('summary.emptyWillRemove')}</p>}
          {draft.trim() && resume && (
            <p className="muted small" id="profile-summary-size">
              {t('summary.size', {
                full: resume.length.toLocaleString(locale),
                short: draft.trim().length.toLocaleString(locale),
                pct: sharePct(draft.trim().length, resume.length)
              })}{' '}
              <span title={t('summary.sizeNote')}>ⓘ</span>
            </p>
          )}
        </>
      ) : (
        <p className="muted small">{t('summary.none')}</p>
      )}

      <div className="toolbar">
        <button
          onClick={() => {
            setResult(null)
            setMessage(null)
            setDialog(true)
          }}
          disabled={Boolean(blockedReason) || props.saving}
          title={blockedReason ?? t('summary.createHint')}
        >
          {saved ? t('summary.update') : t('summary.create')}
        </button>
        {blockedReason && <span className="muted small">{blockedReason}</span>}
      </div>

      {result && (
        <div className="ok-box small" role="status">
          {t('summary.done')}
          {result.omitted.length > 0 && (
            <div>
              {t('summary.omitted')} {result.omitted.join('; ')}
            </div>
          )}
          {result.unmatchedNumbers.length > 0 && (
            <div>{t('summary.numbers', { list: result.unmatchedNumbers.join(', ') })}</div>
          )}
          {/* Plan 9.3: dates or an intro section the model left in after one fix: the user removes them. */}
          {result.formatIssues.length > 0 && <div>{t('summary.formatIssues')}</div>}
        </div>
      )}
      {message && <div className="error-box small">{message}</div>}

      <SummaryDialog
        open={dialog}
        onClose={() => setDialog(false)}
        saved={saved}
        draftDirty={draftDirty}
        resumeChars={resume.length}
        onDone={setResult}
      />
    </section>
  )
}
