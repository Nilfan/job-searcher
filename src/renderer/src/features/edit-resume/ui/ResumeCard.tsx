import { useEffect, useState } from 'react'
import { RESUME_MAX_CHARS, type ResumeInfo } from '@contract/types'
import { setProfile } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

/**
 * Resume: upload a file (its text is extracted), then read and rewrite that text freely. The text is part of the
 * About me draft and is saved by the page's one Save button (plan 7.6); uploading a file is a separate action that
 * replaces the saved text at once. The saved text is exactly what the search prompt uses. Plan 7.10: the page puts
 * it in a collapsible block, so this renders the content only.
 */
export function ResumeCard(props: {
  resume: ResumeInfo | null
  /** The text being edited (the page draft). */
  draft: string
  onDraft(text: string): void
  /** Validation or save error of the text, shown under it. */
  error?: string | null
  /** The page is saving: no upload meanwhile. */
  saving?: boolean
}) {
  const { t, locale } = useI18n()
  const { resume, draft } = props
  /** Editor open without any resume yet ("write it yourself"). */
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // Cleared (Stage 3.9): an earlier "uploaded" message no longer describes anything.
  useEffect(() => {
    if (!resume) setMessage(null)
  }, [resume])

  const dirty = draft !== (resume?.text ?? '')

  async function pick() {
    setMessage(null)
    setBusy(true)
    try {
      const next = await window.api.profile.pickResume()
      if (next) {
        setProfile(next)
        setWriting(false)
        setMessage({ ok: true, text: t('profile.resumeLoaded') })
      }
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e, locale) })
    } finally {
      setBusy(false)
    }
  }

  function upload() {
    // Uploading replaces the text, including hand edits: ask first.
    if ((resume?.editedAt || dirty) && !window.confirm(t('profile.replaceEditedConfirm'))) return
    void pick()
  }

  const source = resume
    ? [
        resume.fileName
          ? t('profile.fromFile', {
              file: resume.fileName,
              date: formatDateTime(resume.uploadedAt, locale)
            })
          : t('profile.typed'),
        resume.editedAt && t('profile.editedAt', { date: formatDateTime(resume.editedAt, locale) })
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div id="profile-resume-card">
      {!resume && !writing ? (
        <>
          <p className="muted">{t('profile.resumeHint')}</p>
          <div className="toolbar">
            <button className="primary" onClick={upload} disabled={busy || props.saving}>
              {busy ? t('profile.reading') : t('profile.upload')}
            </button>
            <button onClick={() => setWriting(true)} disabled={busy}>
              {t('profile.writeInstead')}
            </button>
          </div>
        </>
      ) : (
        <>
          {resume && <div className="muted small">{source}</div>}
          <p className="muted small">{t('profile.editHint')}</p>
          <textarea
            id="profile-resume"
            className="resume-editor"
            rows={18}
            value={draft}
            onChange={(e) => props.onDraft(e.target.value)}
            placeholder={t('profile.resumePlaceholder')}
            spellCheck={false}
            aria-label={t('profile.resume')}
            aria-invalid={props.error ? true : undefined}
            aria-describedby={props.error ? 'profile-resume-error' : undefined}
          />
          {props.error && (
            <small className="field-error" id="profile-resume-error">
              {props.error}
            </small>
          )}
          <div className="toolbar">
            <span className="muted small">
              {t('profile.chars', { n: draft.length.toLocaleString(locale) })}
              {draft.length > RESUME_MAX_CHARS && ` / ${RESUME_MAX_CHARS.toLocaleString(locale)}`}
            </span>
            <span className="spacer" />
            <button onClick={upload} disabled={busy || props.saving}>
              {resume?.fileName ? t('profile.replace') : t('profile.upload')}
            </button>
          </div>
        </>
      )}

      {message && <div className={message.ok ? 'ok-box' : 'error-box'}>{message.text}</div>}
    </div>
  )
}
