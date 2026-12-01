import { useEffect, useState } from 'react'
import type { ProfileData, ResumeInfo } from '@contract/types'
import { setProfile } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

/**
 * Resume: upload a file (its text is extracted), then read and rewrite that text freely.
 * The saved text is exactly what the search prompt uses.
 */
export function ResumeCard(props: { resume: ResumeInfo | null }) {
  const { t, locale } = useI18n()
  const { resume } = props
  const [draft, setDraft] = useState(resume?.text ?? '')
  /** Editor open without any resume yet ("write it yourself"). */
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // A new upload or a save from elsewhere replaces the draft.
  useEffect(() => {
    setDraft(resume?.text ?? '')
  }, [resume?.text])

  const dirty = draft !== (resume?.text ?? '')

  async function act(action: () => Promise<ProfileData | null>, ok: string) {
    setMessage(null)
    setBusy(true)
    try {
      const next = await action()
      if (next) {
        setProfile(next)
        setWriting(false)
        setMessage({ ok: true, text: ok })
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
    void act(() => window.api.profile.pickResume(), t('profile.resumeLoaded'))
  }

  function remove() {
    if (!window.confirm(t('profile.removeConfirm'))) return
    void act(() => window.api.profile.removeResume(), t('profile.resumeRemoved'))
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
    <div className="card">
      <h3>{t('profile.resume')}</h3>

      {!resume && !writing ? (
        <>
          <p className="muted">{t('profile.resumeHint')}</p>
          <div className="toolbar">
            <button className="primary" onClick={upload} disabled={busy}>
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
            className="resume-editor"
            rows={18}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t('profile.resumePlaceholder')}
            spellCheck={false}
          />
          <div className="toolbar">
            <button
              className="primary"
              disabled={busy || !dirty || !draft.trim()}
              onClick={() => void act(() => window.api.profile.saveResumeText(draft), t('profile.resumeSaved'))}
            >
              {t('profile.saveText')}
            </button>
            {dirty && (
              <button className="link" onClick={() => (resume ? setDraft(resume.text) : setWriting(false))}>
                {t('profile.revert')}
              </button>
            )}
            <span className="muted small">{t('profile.chars', { n: draft.length.toLocaleString(locale) })}</span>
            <span className="spacer" />
            <button onClick={upload} disabled={busy}>
              {resume?.fileName ? t('profile.replace') : t('profile.upload')}
            </button>
            {resume && (
              <button onClick={remove} disabled={busy}>
                {t('profile.remove')}
              </button>
            )}
          </div>
        </>
      )}

      {message && <div className={message.ok ? 'ok-box' : 'error-box'}>{message.text}</div>}
    </div>
  )
}
