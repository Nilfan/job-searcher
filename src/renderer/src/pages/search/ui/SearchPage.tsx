import { useEffect, useMemo, useState } from 'react'
import type { JobRow, RunBatch, RunLaunch, RunPlan, RunSummary } from '@contract/types'
import { useJobs } from '@/entities/job'
import { nextScheduledRun, useSchedules } from '@/entities/schedule'
import { PromptDialog, liveTally, promptMeta, useSearchRun } from '@/entities/search-run'
import { useProfile } from '@/entities/profile'
import { useSession } from '@/entities/session'
import { useAppInfo } from '@/shared/config'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { JobsTable } from '@/widgets/jobs-table'
import { LaunchSearchButton } from '@/widgets/launch-search'
import { PageTitle } from '@/shared/ui'

/** The run's jobs with their current status and dates; `change` and `updates` stay as the run recorded them. */
function withCurrentState(run: RunSummary, jobs: JobRow[]): RunSummary {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  return { ...run, jobs: run.jobs.map((j) => ({ ...j, ...byId.get(j.id), change: j.change, updates: j.updates })) }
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
  const tally = running ? liveTally(progress) : null
  const updated = run?.jobs.filter((j) => j.updates.length > 0) ?? []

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
        {!canSearch && <span className="muted">{t('search.needSignIn')}</span>}
        {demoMode && <span className="badge demo">{t('search.demo')}</span>}
      </div>
      {profile && !hasResume && (
        // Plan 7.11: a long, full-width button (not a warning and not a link) that leads to filling in the resume.
        // The arrow is decorative, so screen readers get only the text.
        <button type="button" className="need-resume" onClick={() => props.onOpenProfile('resume')}>
          <span className="need-resume-text">{t('search.needResume')}</span>
          <span className="need-resume-arrow" aria-hidden="true">
            →
          </span>
        </button>
      )}
      {nextScheduled && (
        <p className="muted small">{t('search.nextScheduled', { time: formatDateTime(nextScheduled, locale) })}</p>
      )}

      {error ? <div className="error-box">{translateError(t, error, locale)}</div> : null}

      {(running || progress.length > 0) && (
        <div className="progress">
          {running === 'schedule' && <div className="pending">{t('search.scheduledRunning')}</div>}
          {running && <div className="pending">{t('search.running')}</div>}
          {tally && <div className="live-tally">{t('run.live', tally)}</div>}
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
            {run.stopReason && <div>{t(`run.stop.${run.stopReason}`)}</div>}
            {run.partial && <div className="partial">{t('run.partial')}</div>}
            {run.error && <div className="error">{translateError(t, run.error, locale)}</div>}
            {run.launch && <RunLaunchLine launch={run.launch} />}
            {run.plan && <RunPlanDetails plan={run.plan} />}
            {run.batches.length > 0 && <RunBatches batches={run.batches} />}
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
                badge={(job) => {
                  const j = run.jobs.find((x) => x.id === job.id)
                  return j?.change === 'new' ? 'badge.new' : j?.updates.length ? 'badge.updated' : 'badge.seen'
                }}
                onResult={setError}
              />
            </div>
          )}
          {updated.length > 0 && (
            <details className="rejected">
              <summary>{t('run.updates.title', { n: updated.length })}</summary>
              {updated.map((j) => (
                <div key={j.id}>
                  <b>{j.company}</b> — {j.title}:{' '}
                  {j.updates.map((u) => `${t(`run.update.${u.field}`)}: ${u.from} → ${u.to}`).join('; ')}
                </div>
              ))}
            </details>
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

/** Stage 6: the short plan the run started with (what it intended; the batches show what was done). */
function RunPlanDetails({ plan }: { plan: RunPlan }) {
  const { t, locale } = useI18n()
  return (
    <details className="small">
      <summary>{t('run.plan.title')}</summary>
      <ul>
        <li>{plan.automatic ? t('run.plan.auto') : t('run.plan.directions', { list: plan.directions.join('; ') })}</li>
        <li>{t('run.plan.paths')}</li>
        {plan.exampleQueries.length > 0 && <li>{t('run.plan.queries', { list: plan.exampleQueries.join('; ') })}</li>}
        <li>{t('run.plan.sources')}</li>
        <li>{t('run.plan.budget', { batches: plan.maxBatches, jobs: plan.maxJobs })}</li>
        <li>
          {plan.previous.some((p) => p.directions.length)
            ? t('run.plan.previous', {
                list: plan.previous
                  .filter((p) => p.directions.length)
                  .map(
                    (p) =>
                      t('run.plan.previousItem', {
                        date: formatDateTime(p.at, locale),
                        directions: p.directions.join('; ')
                      }) + (p.exhausted.length ? t('run.plan.previousExhausted', { list: p.exhausted.join('; ') }) : '')
                  )
                  .join(' · ')
              })
            : t('run.plan.first')}
        </li>
      </ul>
    </details>
  )
}

/** Stage 6: what each batch did: directions with their outcome, queries, employers and what stayed unknown. */
function RunBatches({ batches }: { batches: RunBatch[] }) {
  const { t } = useI18n()
  return (
    <details className="small run-batches">
      <summary>{t('run.batches.title', { n: batches.length })}</summary>
      {batches.map((b) => (
        <div key={b.n} className="run-batch">
          <div>
            {b.status === 'done'
              ? t('run.batch.line', { n: b.n, candidates: b.candidates, accepted: b.accepted, stored: b.stored })
              : b.status === 'running'
                ? t('run.batch.running', { n: b.n })
                : t('run.batch.failed', { n: b.n, error: b.error ?? '' })}
          </div>
          {b.directions.length > 0 && (
            <ul>
              {b.directions.map((d, i) => (
                <li key={i}>
                  {d.text} <span className="muted">({t(`run.path.${d.path}`)})</span> — {t(`run.outcome.${d.outcome}`)}
                  {d.reason && <span className="muted">: {d.reason}</span>}
                </li>
              ))}
            </ul>
          )}
          {b.queries.length > 0 && (
            <div className="muted">{t('run.batch.queries', { list: b.queries.join('; ') })}</div>
          )}
          {b.employersReviewed.length > 0 && (
            <div className="muted">{t('run.batch.employers', { list: b.employersReviewed.join(', ') })}</div>
          )}
          {b.unknowns.length > 0 && (
            <div className="muted">{t('run.batch.unknowns', { list: b.unknowns.join('; ') })}</div>
          )}
          {b.next && <div className="muted">{t('run.batch.next', { next: b.next })}</div>}
        </div>
      ))}
    </details>
  )
}
