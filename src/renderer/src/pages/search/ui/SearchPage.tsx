import { useEffect, useMemo, useState } from 'react'
import type { JobRow, RunLaunch, RunSummary } from '@contract/types'
import { useJobs } from '@/entities/job'
import { nextScheduledRun, useSchedules } from '@/entities/schedule'
import { PromptDialog, promptMeta, useSearchRun } from '@/entities/search-run'
import { useProfile } from '@/entities/profile'
import { useSession } from '@/entities/session'
import { useAppInfo } from '@/shared/config'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { JobsTable } from '@/widgets/jobs-table'
import { LaunchSearchButton } from '@/widgets/launch-search'
import { PageTitle } from '@/shared/ui'

/** The run's jobs with their current status and dates; `change` (new / seen) stays as the run recorded it. */
function withCurrentState(run: RunSummary, jobs: JobRow[]): RunSummary {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  return { ...run, jobs: run.jobs.map((j) => ({ ...j, ...byId.get(j.id), change: j.change })) }
}

export function SearchPage(props: {
  onOpenJobs(tab: 'found' | 'dropped'): void
  onOpenPreferences(kind: 'company' | 'job'): void
  onOpenProfile(part?: 'resume'): void
}) {
  const { t, locale } = useI18n()
  const { signedIn } = useSession()
  const { demoMode } = useAppInfo()
  const canSearch = signedIn || demoMode
  // Plan 4.7: no search without a saved resume (wishes alone are not enough); the service checks it too.
  const profile = useProfile()
  const hasResume = Boolean(profile?.resume?.text.trim())
  const { running, progress, lastRun } = useSearchRun()
  const { jobs } = useJobs()
  const nextScheduled = nextScheduledRun(useSchedules())
  const [error, setError] = useState<unknown>(null)
  const [showRunPrompt, setShowRunPrompt] = useState(false)

  // A new search (also a scheduled one) clears the previous error.
  useEffect(() => {
    if (running) setError(null)
  }, [running])

  const run = useMemo(() => lastRun && withCurrentState(lastRun, jobs), [lastRun, jobs])

  return (
    <div className="section wide">
      <PageTitle title={t('search.title')} info={t('search.intro')} infoLabel={t('page.about')} />

      <div className="toolbar">
        <LaunchSearchButton
          canSearch={canSearch && hasResume}
          onResult={setError}
          onOpenPreferences={props.onOpenPreferences}
          onOpenProfile={props.onOpenProfile}
        />
        {profile && !hasResume && (
          <button className="link need-resume" onClick={() => props.onOpenProfile('resume')}>
            {t('search.needResume')}
          </button>
        )}
        {!canSearch && <span className="muted">{t('search.needSignIn')}</span>}
        {demoMode && <span className="badge demo">{t('search.demo')}</span>}
      </div>
      {nextScheduled && (
        <p className="muted small">{t('search.nextScheduled', { time: formatDateTime(nextScheduled, locale) })}</p>
      )}

      {error ? <div className="error-box">{translateError(t, error, locale)}</div> : null}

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
            {run.launch && <RunLaunchLine launch={run.launch} />}
            {run.notes && <div className="muted">{t('run.notes', { notes: run.notes })}</div>}
            {run.prompt && (
              <button className="link small" onClick={() => setShowRunPrompt(true)}>
                {t('prompt.showLast')}
              </button>
            )}
          </div>

          {run.status === 'completed' && run.jobs.length === 0 && <p className="muted">{t('run.empty')}</p>}
          {run.jobs.length > 0 && (
            <div className="table-x">
              <JobsTable
                jobs={run.jobs}
                badge={(job) => (run.jobs.find((j) => j.id === job.id)?.change === 'new' ? 'badge.new' : 'badge.seen')}
                onResult={setError}
              />
            </div>
          )}
          {run.jobs.length > 0 && (
            <button className="link small" onClick={() => props.onOpenJobs('found')}>
              {t('run.openFound')}
            </button>
          )}

          {run.rejected.length > 0 && (
            <details className="rejected">
              <summary>{t('run.dropped', { count: run.rejected.length })}</summary>
              <button className="link small" onClick={() => props.onOpenJobs('dropped')}>
                {t('run.openDropped')}
              </button>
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
        open={showRunPrompt}
        title={t('prompt.lastTitle', { id: run?.id ?? '' })}
        prompt={run?.prompt ?? ''}
        meta={run?.prompt ? promptMeta(t, locale, run.prompt, run.model) : ''}
        onClose={() => setShowRunPrompt(false)}
      />
    </div>
  )
}

/** Stage 5: what the run was confirmed with, and how it differed from the saved settings. */
function RunLaunchLine({ launch }: { launch: RunLaunch }) {
  const { t } = useI18n()
  return (
    <div className="small">
      {t('run.launch', { n: launch.maxJobs, mode: t(`launch.mode.${launch.mode}`) })}
      {launch.direction && <span className="muted"> — {launch.direction.split('\n').join('; ')}</span>}
      {launch.changes.length > 0 && (
        <details>
          <summary>{t('launch.changesTitle', { n: launch.changes.length })}</summary>
          <ul>
            {launch.changes.map((c, i) => (
              <li key={i}>{t(`launch.change.${c.kind}`, { detail: c.detail })}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
