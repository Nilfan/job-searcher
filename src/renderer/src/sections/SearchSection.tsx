import { useCallback, useEffect, useState } from 'react'
import type { JobRow, JobStatus, PromptPreview, RunSummary, RunTrigger } from '../../../shared/types'
import { JobsTable } from '../components/JobsTable'
import { PromptDialog } from '../components/PromptDialog'
import { translateError, useI18n, type MessageKey } from '../i18n'
import { formatDateTime } from '../lib/format'

type ProgressLine = { key: MessageKey; detail: string | null }

export function SearchSection(props: { canSearch: boolean; demoMode: boolean; onJobsChanged(): void }) {
  const { t, locale } = useI18n()
  const { onJobsChanged } = props
  const [running, setRunning] = useState<RunTrigger | null>(null)
  const [progress, setProgress] = useState<ProgressLine[]>([])
  const [run, setRun] = useState<RunSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nextScheduled, setNextScheduled] = useState<string | null>(null)
  /** Prompt waiting for confirmation before a manual search. */
  const [preview, setPreview] = useState<PromptPreview | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [showRunPrompt, setShowRunPrompt] = useState(false)

  const refreshTimes = useCallback(async () => {
    const next = (await window.api.schedules.list())
      .map((s) => s.nextRunAt)
      .filter((x): x is string => x !== null)
      .sort()[0]
    setNextScheduled(next ?? null)
  }, [])

  useEffect(() => {
    void window.api.search.lastRun().then(setRun)
    void window.api.search.isRunning().then((r) => setRunning(r ? 'manual' : null))
    void refreshTimes()
    // Scheduled runs have no button click: the section follows the main process events.
    const id = window.api.onEvent((e) => {
      if (e.type === 'search_started') {
        setRunning(e.trigger)
        setProgress([])
        setError(null)
      } else if (e.type === 'search_progress') {
        setProgress((p) => [...p.slice(-49), { key: `progress.${e.key}` as MessageKey, detail: e.detail }])
      } else if (e.type === 'search_finished') {
        setRun(e.run)
        setRunning(null)
        onJobsChanged()
        void refreshTimes()
      } else if (e.type === 'schedules_changed') {
        void refreshTimes()
      }
    })
    // Keeps "next scheduled search" fresh.
    const timer = setInterval(() => void refreshTimes(), 60_000)
    return () => {
      window.api.offEvent(id)
      clearInterval(timer)
    }
  }, [onJobsChanged, refreshTimes])

  /** Step 1 of a manual search: build the prompt and show it. Nothing is sent yet. */
  async function prepare() {
    setError(null)
    setPreparing(true)
    try {
      setPreview(await window.api.search.preview())
    } catch (e) {
      // Cannot start (missing resume, not signed in, …).
      setError(translateError(t, e, locale))
    } finally {
      setPreparing(false)
    }
  }

  /** Step 2: send exactly the prompt that was shown. */
  async function confirm() {
    if (!preview) return
    const id = preview.id
    setPreview(null)
    try {
      await window.api.search.start(id)
    } catch (e) {
      setError(translateError(t, e, locale))
      void refreshTimes()
    }
  }

  const promptMeta = (prompt: string, model: string | null, schemaChars?: number) =>
    [
      t('prompt.chars', { n: prompt.length.toLocaleString(locale) }),
      schemaChars !== undefined && t('prompt.schema', { n: schemaChars.toLocaleString(locale) }),
      t('prompt.model', { model: model ?? t('models.default') })
    ]
      .filter(Boolean)
      .join(' · ')

  async function onStatus(id: number, status: JobStatus | null) {
    setError(null)
    try {
      const all = new Map((await window.api.jobs.setStatus(id, status)).map((j): [number, JobRow] => [j.id, j]))
      setRun((r) => r && { ...r, jobs: r.jobs.map((j) => ({ ...j, ...all.get(j.id), change: j.change })) })
      onJobsChanged()
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  return (
    <div className="section wide">
      <h2>{t('search.title')}</h2>
      <p className="muted">{t('search.intro')}</p>

      <div className="toolbar">
        {running ? (
          <button onClick={() => void window.api.search.cancel()}>{t('search.stop')}</button>
        ) : (
          <button className="primary big" disabled={!props.canSearch || preparing} onClick={() => void prepare()}>
            {preparing ? t('prompt.preparing') : t('search.start')}
          </button>
        )}
        {!props.canSearch && <span className="muted">{t('search.needSignIn')}</span>}
        {props.demoMode && <span className="badge demo">{t('search.demo')}</span>}
      </div>
      {nextScheduled && (
        <p className="muted small">{t('search.nextScheduled', { time: formatDateTime(nextScheduled, locale) })}</p>
      )}

      {error && <div className="error-box">{error}</div>}

      {(running || progress.length > 0) && (
        <div className="progress">
          {running === 'schedule' && <div className="pending">{t('search.scheduledRunning')}</div>}
          {running && <div className="pending">{t('search.running')}</div>}
          {progress.map((p, i) => (
            <div key={i}>{t(p.key, { detail: p.detail ?? '' })}</div>
          ))}
        </div>
      )}

      {run && !running && (
        <>
          <div className={`run-summary ${run.status}`}>
            {t('run.last', {
              id: run.id,
              status: t(`run.status.${run.status}`),
              date: formatDateTime(run.startedAt, locale)
            })}
            {run.trigger === 'schedule' && t('run.triggerSchedule')}
            {run.adapter === 'fake' && t('run.testAdapter')}
            {run.model && t('run.model', { model: run.model })}
            {t('run.counts', {
              found: run.jobs.length,
              fresh: run.jobs.filter((j) => j.change === 'new').length,
              dropped: run.rejected.length
            })}
            {run.error && <div className="error">{translateError(t, run.error, locale)}</div>}
            {run.notes && <div className="muted">{t('run.notes', { notes: run.notes })}</div>}
            {run.prompt && (
              <button className="link small" onClick={() => setShowRunPrompt(true)}>
                {t('prompt.showLast')}
              </button>
            )}
          </div>

          {run.status === 'completed' && run.jobs.length === 0 && <p className="muted">{t('run.empty')}</p>}
          {run.jobs.length > 0 && (
            <JobsTable
              jobs={run.jobs}
              badge={(job) => (run.jobs.find((j) => j.id === job.id)?.change === 'new' ? 'badge.new' : 'badge.seen')}
              onStatus={(id, s) => void onStatus(id, s)}
            />
          )}

          {run.rejected.length > 0 && (
            <details className="rejected">
              <summary>{t('run.dropped', { count: run.rejected.length })}</summary>
              {run.rejected.map((r, i) => (
                <div key={i}>
                  <b>{r.company}</b>
                  {r.title && ` — ${r.title}`}: {t(`reason.${r.reason}`)}. <span className="muted">{r.details}</span>
                </div>
              ))}
            </details>
          )}
        </>
      )}

      <PromptDialog
        open={preview !== null}
        title={t('prompt.confirmTitle')}
        prompt={preview?.prompt ?? ''}
        meta={preview ? promptMeta(preview.prompt, preview.model, preview.schemaChars) : ''}
        onClose={() => setPreview(null)}
        onConfirm={() => void confirm()}
      />
      <PromptDialog
        open={showRunPrompt}
        title={t('prompt.lastTitle', { id: run?.id ?? '' })}
        prompt={run?.prompt ?? ''}
        meta={run?.prompt ? promptMeta(run.prompt, run.model) : ''}
        onClose={() => setShowRunPrompt(false)}
      />
    </div>
  )
}
