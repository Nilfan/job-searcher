import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RejectedCandidate } from '@contract/search/result'
import type { JobRow, RunBatch, RunLaunch, RunPlan, RunSummary, RunTrigger } from '@contract/types'
import { rankJobs } from '@contract/search/assessment'
import { focusCompany, useCompanies } from '@/entities/company'
import { useJobs } from '@/entities/job'
import { usePreferences } from '@/entities/preference-profile'
import { CompanyRatingStars } from '@/features/rate-company'
import { nextScheduledRun, useSchedules } from '@/entities/schedule'
import {
  PromptDialog,
  currentFocus,
  liveTally,
  promptMeta,
  shortDirection,
  useSearchRun,
  type ProgressLine
} from '@/entities/search-run'
import { useProfile } from '@/entities/profile'
import { useAiProvider } from '@/entities/ai-provider'
import { useSession } from '@/entities/session'
import { useAppInfo } from '@/shared/config'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { JobsTable } from '@/widgets/jobs-table'
import { LaunchSearchButton } from '@/widgets/launch-search'
import { FieldInfo, PageTitle } from '@/shared/ui'

/**
 * The run's jobs with their current status and dates; `change`, `updates` and the assessment stay as the run
 * recorded them. Stage 8: ordered from the best match (rule fit, then interest, then confirmation).
 */
function withCurrentState(run: RunSummary, jobs: JobRow[]): RunSummary {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  const current = run.jobs.map((j) => ({
    ...j,
    ...byId.get(j.id),
    change: j.change,
    updates: j.updates,
    assessment: j.assessment
  }))
  return { ...run, jobs: rankJobs(current) }
}

export function SearchPage(props: {
  onOpenJobs(tab: 'found' | 'dropped'): void
  onOpenCompanies(): void
  onOpenPreferences(kind: 'company' | 'job'): void
  onOpenProfile(part?: 'resume' | 'summary'): void
}) {
  const { t, locale } = useI18n()
  const { signedIn } = useSession()
  const { claudeReady } = useAiProvider()
  const { demoMode } = useAppInfo()
  // Plan 8.2: any ready AI account; the run checks the account its parameters chose.
  const canSearch = signedIn || claudeReady || demoMode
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
  const updated = run?.jobs.filter((j) => j.updates.length > 0) ?? []
  const fresh = run?.jobs.filter((j) => j.change === 'new').length ?? 0
  const limit = run?.launch?.maxJobs ?? null
  // Stage 8: fewer new jobs than the limit is a result, not a failure: say why, never pad the list.
  const fewer = run && limit !== null && fresh < limit && run.stopReason !== 'limit' && run.status !== 'running'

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

      {(running || progress.length > 0 || run) && (
        <>
          <SearchStatus
            running={running}
            progress={progress}
            run={running ? null : run}
            fewer={fewer ? { n: fresh, limit: limit! } : null}
          />
          <SearchLogs
            running={running}
            progress={progress}
            run={running ? null : run}
            onShowPrompt={() => setShowRunPrompt(true)}
          />
        </>
      )}

      {run && !running && (
        <>
          {run.status === 'completed' && run.jobs.length === 0 && <p className="muted">{t('run.empty')}</p>}
          {run.jobs.length > 0 && (
            // Plan 8.1: a heading for the results; how they are ordered is in its (i).
            <div className="results-head">
              <h3>{t('run.foundTitle', { n: run.jobs.length })}</h3>
              <FieldInfo field={t('run.foundTitle', { n: run.jobs.length })} text={t('run.ranked')} />
            </div>
          )}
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

          {run.watch.length > 0 && <RunWatch watch={run.watch} onOpenCompanies={props.onOpenCompanies} />}
          {(run.jobs.length > 0 || run.watch.length > 0) && <RunFeedback onOpenPreferences={props.onOpenPreferences} />}

          {run.rejected.length > 0 && (
            <RunDropped rejected={run.rejected} onOpenDropped={() => props.onOpenJobs('dropped')} />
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

/**
 * Plan 8.1: the current state of the search, always visible. While a search runs it sticks to the top of the page:
 * the batch tally, what the batch is checking (only what was actually asked; "preparing" before that), and the
 * latest message. After a run: its outcome in one or two lines; the details are in the logs.
 */
function SearchStatus(props: {
  running: RunTrigger | null
  progress: ProgressLine[]
  run: RunSummary | null
  fewer: { n: number; limit: number } | null
}) {
  const { t, locale } = useI18n()
  const { running, progress, run } = props
  if (running) {
    const tally = liveTally(progress)
    const focus = currentFocus(progress)
    const latest = progress.findLast((p) => !p.key.startsWith('progress.focus.'))
    return (
      <div className="search-status running" role="status" aria-live="polite" data-state="running">
        <b>{t(running === 'schedule' ? 'search.scheduledRunning' : 'search.running')}</b>
        {tally && <span className="live-tally">{t('run.live', tally)}</span>}
        <div className="search-focus" title={focus?.detail ?? undefined}>
          {focus
            ? t(focus.key, { detail: focus.detail ? shortDirection(focus.detail) : '' })
            : t('search.focus.preparing')}
        </div>
        {latest && <div className="muted small">{t(latest.key, { detail: latest.detail ?? '' })}</div>}
      </div>
    )
  }
  if (!run) return null
  return (
    <div className={`search-status ${run.status}`} data-state="finished">
      <b>
        {t('run.statusLine', {
          id: run.id,
          status: t(`run.status.${run.status}`),
          date: formatDateTime(run.finishedAt ?? run.startedAt, locale)
        })}
      </b>
      {run.stopReason && <div>{t(`run.stop.${run.stopReason}`)}</div>}
      {props.fewer && <div>{t('run.fewer', props.fewer)}</div>}
      {run.partial && <div className="partial">{t('run.partial')}</div>}
      {run.error && <div className="error">{translateError(t, run.error, locale)}</div>}
    </div>
  )
}

/**
 * Plan 8.1: "Search logs", closed by default. The one-line header says when the run finished (or that it is
 * running), the model and the counts; inside are the run's details and the progress messages. Only the user
 * opens or closes it: updates never change it.
 */
function SearchLogs(props: {
  running: RunTrigger | null
  progress: ProgressLine[]
  run: RunSummary | null
  onShowPrompt(): void
}) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const { running, progress, run } = props
  const tally = running ? liveTally(progress) : null
  const meta = running
    ? [t('logs.running'), ...(tally ? [t('run.live', tally)] : [])]
    : run
      ? [
          ...(run.finishedAt ? [formatDateTime(run.finishedAt, locale)] : []),
          ...(run.model ? [run.model] : []),
          t('logs.found', { n: run.jobs.length }),
          t('logs.dropped', { n: run.rejected.length })
        ]
      : []
  return (
    <details className="search-logs" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="search-logs-title">{t('logs.title')}</span>
        <span className="search-logs-meta muted small">{meta.join(' · ')}</span>
      </summary>
      {run && (
        <div className={`run-summary ${run.status}`}>
          {t('run.last', {
            id: run.id,
            status: t(`run.status.${run.status}`),
            date: formatDateTime(run.startedAt, locale)
          })}
          {run.trigger === 'schedule' && t('run.triggerSchedule')}
          {run.adapter === 'fake' && t('run.testAdapter')}
          {/* Plan 8.2: the account the run used. */}
          {run.adapter !== 'fake' &&
            t('run.account', { account: t(run.adapter === 'claude' ? 'provider.claude' : 'provider.openai') })}
          {run.model && t('run.model', { model: run.model })}
          {t('run.counts', {
            found: run.jobs.length,
            fresh: run.jobs.filter((j) => j.change === 'new').length,
            dropped: run.rejected.length
          })}
          {run.launch && <RunLaunchLine launch={run.launch} />}
          {run.plan && <RunPlanDetails plan={run.plan} />}
          {run.batches.length > 0 && <RunBatches batches={run.batches} />}
          {run.notes && <div className="muted">{t('run.notes', { notes: run.notes })}</div>}
          {run.prompt && (
            <button className="link small" onClick={props.onShowPrompt}>
              {t('prompt.showLast')}
            </button>
          )}
        </div>
      )}
      {progress.length > 0 && <LogLines lines={progress} open={open} />}
    </details>
  )
}

/**
 * Plan 8.1: the progress messages in their own scroll box. New messages scroll it down only while the user is at
 * the bottom; reading further up keeps the position. Only the box scrolls, never the page.
 */
function LogLines(props: { lines: ProgressLine[]; open: boolean }) {
  const { t } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const last = props.lines.at(-1)
  useLayoutEffect(() => {
    const el = box.current
    if (el && atBottom.current) el.scrollTop = el.scrollHeight
  }, [props.lines.length, last, props.open])
  return (
    <div
      ref={box}
      className="progress"
      tabIndex={0}
      aria-label={t('logs.messages')}
      onScroll={(e) => {
        const el = e.currentTarget
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
      }}
    >
      {props.lines.map((p, i) => (
        <div key={i}>{t(p.key, { detail: p.detail ?? '' })}</div>
      ))}
    </div>
  )
}

/** Plan 8.1: what the run dropped, in a framed, collapsible section like "Companies to watch". */
function RunDropped(props: { rejected: RejectedCandidate[]; onOpenDropped(): void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <details className="card run-dropped" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <h4>{t('run.dropped', { count: props.rejected.length })}</h4>
      </summary>
      <button className="link small" onClick={props.onOpenDropped}>
        {t('run.openDropped')}
      </button>
      {props.rejected.map((r, i) => (
        <div key={i} className="small">
          <b>{r.company}</b>
          {r.title && ` — ${r.title}`}: {t(`reason.${r.reason}`)}. <span className="muted">{r.details}</span>
        </div>
      ))}
    </details>
  )
}

/** Stage 8: companies the run kept for watching (fitting, no matching open role now), with stars to rate them. */
function RunWatch(props: { watch: RunSummary['watch']; onOpenCompanies(): void }) {
  const { t } = useI18n()
  const { companies } = useCompanies()
  const [error, setError] = useState<unknown>(null)
  return (
    <section className="run-watch card">
      <h4>{t('run.watch.title', { n: props.watch.length })}</h4>
      <p className="muted small">{t('run.watch.hint')}</p>
      {error ? <div className="error-box">{translateError(t, error)}</div> : null}
      <ul>
        {props.watch.map((w) => {
          const card = companies.find((c) => c.id === w.companyId)
          return (
            // Plan 8.1: name (a link to its card in Companies) → stars → dash → why it is watched.
            <li key={w.name}>
              {w.companyId !== null ? (
                <button
                  className="link company-link"
                  onClick={() => {
                    focusCompany(w.companyId!)
                    props.onOpenCompanies()
                  }}
                >
                  {w.name}
                </button>
              ) : (
                <b>{w.name}</b>
              )}
              {card && <CompanyRatingStars company={card} onResult={setError} />}
              {w.reason && <span className="muted"> — {w.reason}</span>}
            </li>
          )
        })}
      </ul>
      <button className="link small" onClick={props.onOpenCompanies}>
        {t('run.watch.open')}
      </button>
    </section>
  )
}

/**
 * Stage 8: after a search, the user's own feedback is what teaches the preferences: rate the results, then see
 * which preference profiles need a manual rebuild. The model's estimate never replaces the stars.
 */
function RunFeedback(props: { onOpenPreferences(kind: 'company' | 'job'): void }) {
  const { t } = useI18n()
  const { states } = usePreferences()
  return (
    <section className="run-feedback card">
      <h4>{t('run.feedback.title')}</h4>
      <p className="small">{t('run.feedback.rate')}</p>
      <ul className="small">
        {states.map((s) => (
          <li key={s.kind}>
            <b>{t(`prefs.kind.${s.kind}`)}</b>:{' '}
            {s.building
              ? t('prefs.status.building')
              : !s.profile
                ? t('run.feedback.none')
                : s.stale
                  ? t('run.feedback.stale')
                  : t('run.feedback.fresh')}{' '}
            <button className="link small" onClick={() => props.onOpenPreferences(s.kind)}>
              {t('run.feedback.open')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Stage 5: what the run was confirmed with, and how it differed from the saved settings. */
function RunLaunchLine({ launch }: { launch: RunLaunch }) {
  const { t, locale } = useI18n()
  return (
    <div className="small">
      {t('run.launch', { n: launch.maxJobs, mode: t(`launch.mode.${launch.mode}`) })}
      {launch.direction && <span className="muted"> — {launch.direction.split('\n').join('; ')}</span>}
      {/* Plan 9.1: the run sent the resume summary instead of the full text. */}
      {launch.resumeVariant === 'summary' && (
        <span className="muted">
          {' '}
          · {t('history.resumeSummary')}
          {launch.resumeChars !== undefined &&
            ` (${t('profile.chars', { n: launch.resumeChars.toLocaleString(locale) })})`}
        </span>
      )}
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
        <li>
          {plan.free
            ? t('run.plan.free')
            : plan.automatic
              ? t('run.plan.auto')
              : t('run.plan.directions', { list: plan.directions.join('; ') })}
        </li>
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
