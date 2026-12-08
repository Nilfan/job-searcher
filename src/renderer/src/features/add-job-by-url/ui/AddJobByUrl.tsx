import { useEffect, useId, useState, type FormEvent } from 'react'
import { checkJobUrl, type JobImportCheck } from '@contract/search/job-import-constants'
import type { AiProvider } from '@contract/types'
import { useAiBusy } from '@/entities/ai-activity'
import { claudeDefaults, useAccountOptions, useAiProvider } from '@/entities/ai-provider'
import { useChatSettings, useModels } from '@/entities/codex-model'
import { checkJobImport, focusJob, importJob, useJobImport } from '@/entities/job'
import { useSession } from '@/entities/session'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { AccountModelSelect, ownClose, useModalDialog, type AccountChoice } from '@/shared/ui'

/**
 * Plan 4.8: "Job URL" + "Add with AI", the first action of Jobs. Only a full http(s) link to one posting is accepted;
 * anything else is refused here (and again in main) before a dialog or a model call. A correct link opens a dialog to
 * prepare and confirm: what the model will do, the account → model → effort of this task, a stored job the link
 * already points to, what the profile lacks. Nothing is sent before "Add".
 *
 * Addendum: once main accepts the task the dialog closes at once; the task runs in the background, shown in the
 * notification badge (bottom right) with Stop, and its warnings or errors go to the notification center. Problems
 * that keep the task from starting (account not ready, another task running) stay in the dialog to be fixed. The link
 * stays in the field until a job is saved from it, so a failed attempt can be retried.
 */
export function AddJobByUrl(props: { onOpenProfile(): void }) {
  const { t, locale } = useI18n()
  const errorId = useId()
  const [url, setUrl] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)
  const [check, setCheck] = useState<JobImportCheck | null>(null)
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const provider = useAiProvider()
  const accounts = useAccountOptions({ ready: signedIn, models })
  const ai = useAiBusy('job_import')
  const importing = useJobImport()
  const [choice, setChoice] = useState<AccountChoice>({ provider: 'openai', model: null, effort: null })
  /** The start request is on its way to main (accepting takes a moment: the account is checked). */
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** An account's own saved model and effort: the dialog never changes the model by itself. */
  const appFor = (p: AiProvider) =>
    p === 'claude'
      ? claudeDefaults('app', provider.claudeSettings)
      : { model: settings.model, effort: settings.reasoningEffort }
  const ref = useModalDialog(check !== null, {
    busy: starting,
    onOpen: () => {
      const p = provider.provider ?? 'openai'
      setChoice({ provider: p, ...appFor(p) })
      setError(null)
    }
  })

  // A job saved from the link in the field: the field is free for the next one. Nothing saved: the link stays.
  const last = importing.last
  useEffect(() => {
    if (!last?.saved) return
    setUrl((cur) => {
      const checked = checkJobUrl(cur)
      return checked.ok && checked.url === last.url ? '' : cur
    })
  }, [last?.seq])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const checked = checkJobUrl(url)
    if (!checked.ok) {
      setInputError(t(`jobImport.url.${checked.problem}` as MessageKey))
      return
    }
    setInputError(null)
    try {
      // Main checks the link again and finds a stored job with it; nothing goes to a model here.
      setCheck(await checkJobImport(checked.url))
    } catch (err) {
      setInputError(translateError(t, err, locale))
    }
  }

  const chosenReady = accounts.find((a) => a.id === choice.provider)?.ready ?? false
  const missing = check?.missing ?? []
  const busy = ai.blocked || importing.running !== null
  const canStart = !starting && !busy && chosenReady && missing.length === 0

  async function start() {
    if (!check || !canStart) return
    setError(null)
    setStarting(true)
    try {
      await importJob(check.url, choice)
      // Accepted: the task runs on; the badge and the notification center show it.
      setCheck(null)
    } catch (err) {
      setError(translateError(t, err, locale))
    } finally {
      setStarting(false)
    }
  }

  function close() {
    setCheck(null)
  }

  return (
    <>
      <form className="add-job-url" onSubmit={(e) => void submit(e)} noValidate>
        <label className="field inline">
          <span>{t('jobImport.url.label')}</span>
          <input
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            placeholder="https://"
            aria-invalid={inputError !== null}
            aria-describedby={inputError ? errorId : undefined}
            title={t('jobImport.url.hint')}
            onChange={(e) => {
              setUrl(e.target.value)
              setInputError(null)
            }}
          />
        </label>
        <button
          type="submit"
          className="primary"
          disabled={busy}
          title={ai.reason ?? (importing.running ? t('jobImport.alreadyRunning') : t('jobImport.url.hint'))}
        >
          {t('jobImport.add')}
        </button>
        {inputError && (
          <small id={errorId} className="error" role="alert">
            {inputError}
          </small>
        )}
      </form>

      <dialog
        ref={ref}
        className="settings confirm-dialog fill-dialog job-import-dialog"
        aria-labelledby="job-import-title"
        onClose={ownClose(close)}
      >
        <h3 id="job-import-title">{t('jobImport.title')}</h3>
        {check && (
          <>
            <p className="job-import-url">
              <a href={check.url} target="_blank" rel="noreferrer">
                {check.url}
              </a>
            </p>
            <p className="small">{t('jobImport.what')}</p>
            {check.officialRoute === 'ashby_api' && <p className="small">{t('jobImport.ashbyRoute')}</p>}
            <p className="muted small">{t('jobImport.usage')}</p>
            <p className="muted small">{t('jobImport.background')}</p>

            {check.existing && (
              <div className="warn-box small">
                {t('jobImport.existing', { title: check.existing.title, company: check.existing.company })}{' '}
                <button
                  className="link"
                  disabled={starting}
                  onClick={() => {
                    close()
                    focusJob(check.existing!.id)
                  }}
                >
                  {t('jobImport.openExisting')}
                </button>
              </div>
            )}

            {missing.length > 0 && (
              <div className="warn-box small" role="alert">
                {missing.map((m) => (
                  <p key={m}>{t(m === 'resume' ? 'jobImport.missing.resume' : 'jobImport.missing.countries')}</p>
                ))}
                <button
                  className="link"
                  onClick={() => {
                    close()
                    props.onOpenProfile()
                  }}
                >
                  {t('jobImport.openProfile')}
                </button>
              </div>
            )}

            <div className="picker fill-model">
              <AccountModelSelect
                variant="picker"
                accounts={accounts}
                value={choice}
                onChange={setChoice}
                defaultsFor={appFor}
                disabled={starting}
              />
            </div>

            {importing.running && (
              <p className="warn-box small" role="status">
                {t('jobImport.alreadyRunning')}
              </p>
            )}
            {error && (
              <div className="error-box small" role="alert">
                {t('jobImport.notStarted', { text: error })}
              </div>
            )}

            <div className="toolbar end">
              <button autoFocus onClick={close} disabled={starting}>
                {t('prefs.cancel')}
              </button>
              <button className="primary" disabled={!canStart} title={ai.reason} onClick={() => void start()}>
                {check.existing ? t('jobImport.update') : t('jobImport.add')}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
