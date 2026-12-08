import { Fragment, useEffect, useState, type ReactNode } from 'react'
import type { JobRow } from '@contract/types'
import { AssessmentChips, isDimmed, JobDetails, SalarySummary } from '@/entities/job'
import { useProfile } from '@/entities/profile'
import { JobNoteEditor, JobRatingStars } from '@/features/rate-job'
import { JobDateCell, JobStatusSelect } from '@/features/set-job-status'
import { JobValiditySelect } from '@/features/set-job-validity'
import { VerifyJobButton } from '@/features/verify-job'
import { DeleteJobButton } from '@/features/delete-record'
import { QueueSalaryButton } from '@/features/fill-salary'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { ChevronDownIcon } from '@/shared/ui'

/** Clicks on these inside a row do their own thing and do not open or close the details. */
const ROW_CONTROLS = 'input, select, textarea, button, a, label, dialog, .stars-wrap'

export function JobsTable(props: {
  jobs: JobRow[]
  /** Optional badge per row, e.g. "new" / "seen before" in a search run. */
  badge?(job: JobRow): MessageKey | null
  /** Applied/Rejected date columns; shown only in "Found jobs". */
  showDates?: boolean
  /** Result of a status or date change made in the table: null on success, else the error. */
  onResult(error: unknown): void
  /** Rows after the jobs, e.g. the marker that loads the next batch of an endless list. */
  footer?: ReactNode
  /**
   * Plan 7.14: each row gets a button (bottom right) that adds the job to the salary lookup queue. Queueing changes
   * nothing about the job: not its stars, validity or application status.
   */
  salaryQueue?: boolean
  /**
   * Plan 4.8: a request to show one job (e.g. right after it was added by URL): its details open, it is scrolled into
   * view and its title gets the focus. Acted on once per `seq`, when the job is among the rows.
   */
  reveal?: { id: number; seq: number } | null
}) {
  const showDates = Boolean(props.showDates)
  const columns = showDates ? 5 : 3
  const { t, locale } = useI18n()
  const profile = useProfile()
  // The minimum salary of About me, to compare known amounts with (information only).
  const wish = profile ? { minSalary: profile.preferences.minSalary, currency: profile.preferences.currency } : null
  const [open, setOpen] = useState<Set<number>>(new Set())
  const reveal = props.reveal
  const revealShown = reveal ? props.jobs.some((j) => j.id === reveal.id) : false
  useEffect(() => {
    if (!reveal || !revealShown) return
    setOpen((s) => (s.has(reveal.id) ? s : new Set(s).add(reveal.id)))
    // After the page's own effects (a changed filter scrolls the list to the top first).
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`job-row-${reveal.id}`)
      row?.scrollIntoView({ block: 'start' })
      row?.querySelector<HTMLElement>('.job-title')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
    // Once per request (seq), and again when the job first appears among the rows.
  }, [reveal?.seq, revealShown])
  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <table className="jobs-table">
      <thead>
        <tr>
          <th>{t('col.job')}</th>
          <th>{t('col.status')}</th>
          {showDates && <th className="date-col">{t('col.applied')}</th>}
          {showDates && <th className="date-col">{t('col.rejected')}</th>}
          <th aria-label={t('job.details')} />
        </tr>
      </thead>
      <tbody>
        {props.jobs.map((job) => {
          const f = job.finding
          const badge = props.badge?.(job)
          const isOpen = open.has(job.id)
          return (
            <Fragment key={job.id}>
              <tr
                id={`job-row-${job.id}`}
                // Dimmed only with a reason the row names itself (plan 8.1): closed, does not exist, not suitable.
                className={`${isDimmed(job) ? 'row unsuitable' : 'row'} toggles${props.salaryQueue ? ' with-queue' : ''}`}
                onClick={(e) => {
                  // The row opens or closes its details, except clicks on its own controls and text selection.
                  if ((e.target as HTMLElement).closest(ROW_CONTROLS)) return
                  if (window.getSelection()?.toString()) return
                  toggle(job.id)
                }}
              >
                <td className="job-cell">
                  <a className="job-title" href={job.url} target="_blank" rel="noreferrer">
                    {job.title}
                  </a>
                  {badge && <span className="badge">{t(badge)}</span>}
                  {job.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
                  {job.addedManually && <span className="badge warn">{t('job.addedManually')}</span>}
                  {job.importOrigin && (
                    <span className="badge" title={job.importOrigin.sourceUrl}>
                      {t('jobImport.badge')}
                    </span>
                  )}
                  {job.addedManually && <VerifyJobButton job={job} onResult={props.onResult} />}

                  <div className="job-company">
                    {job.company}
                    {f.companyAlreadyKnown && <span className="badge">{t('badge.knownCompany')}</span>}
                  </div>
                  <div className="job-interest">
                    <span className="muted small">{t('col.interest')}:</span>
                    <JobRatingStars job={job} onResult={props.onResult} />
                  </div>
                  <div className="job-validity">
                    <JobValiditySelect job={job} compact onResult={props.onResult} />
                  </div>
                  {/* Plan 8.1: country fits and the assessment chips in one wrapping line, in this order. */}
                  <div className="fits job-indicators">
                    {f.countryFits.map((c) => (
                      <span key={c.country} className={`fit ${c.status}`} title={c.reasons.join('\n')}>
                        {c.country}: {t(`fit.${c.status}`)}
                      </span>
                    ))}
                    <AssessmentChips job={job} />
                  </div>
                  <SalarySummary job={job} wish={wish} />
                  <div className="muted small">
                    {f.locations.map((l) => l.text).join(' · ') || t('job.noLocation')} ·{' '}
                    {t('job.foundAt', { date: formatDateTime(job.firstSeenAt, locale) })}
                  </div>
                </td>
                <td>
                  <JobStatusSelect job={job} onResult={props.onResult} />
                  {/* Narrow list (plan 7.2): the dates go under the status instead of their own columns. */}
                  {showDates && (
                    <div className="dates-inline">
                      <label>
                        <span className="muted small">{t('col.applied')}</span>
                        <JobDateCell job={job} field="appliedAt" onResult={props.onResult} />
                      </label>
                      <label>
                        <span className="muted small">{t('col.rejected')}</span>
                        <JobDateCell job={job} field="rejectedAt" onResult={props.onResult} />
                      </label>
                    </div>
                  )}
                </td>
                {showDates && (
                  <td className="date-col">
                    <JobDateCell job={job} field="appliedAt" onResult={props.onResult} />
                  </td>
                )}
                {showDates && (
                  <td className="date-col">
                    <JobDateCell job={job} field="rejectedAt" onResult={props.onResult} />
                  </td>
                )}
                <td className="toggle-col">
                  <button
                    className={`icon details-toggle${isOpen ? ' open' : ''}`}
                    aria-expanded={isOpen}
                    aria-controls={`job-details-${job.id}`}
                    aria-label={isOpen ? t('job.hideDetails') : t('job.details')}
                    title={isOpen ? t('job.hideDetails') : t('job.details')}
                    onClick={() => toggle(job.id)}
                  >
                    <ChevronDownIcon />
                  </button>
                  {/* Plan 7.14: pinned to the bottom right corner of the whole row (see .queue-corner). */}
                  {props.salaryQueue && (
                    <div className="queue-corner">
                      <QueueSalaryButton job={job} />
                    </div>
                  )}
                </td>
              </tr>
              {isOpen && (
                <tr className="details-row" id={`job-details-${job.id}`}>
                  <td colSpan={columns}>
                    <JobDetails job={job} wish={wish} />
                    {/* Plan 7.8: what the user keeps about the job sits last, right above deleting it, in this order:
                        stack → validity with its status → note → delete. */}
                    <div className="job-own">
                      {job.techStack.length > 0 && (
                        <div className="job-stack">
                          <span className="muted small">{t('col.stack')}:</span>
                          <div className="chips">
                            {job.techStack.map((s) => (
                              <span key={s} className="chip">
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="job-feedback">
                        <JobValiditySelect job={job} onResult={props.onResult} />
                        <JobNoteEditor key={job.id} job={job} onResult={props.onResult} />
                      </div>
                    </div>
                    <div className="danger-zone">
                      <DeleteJobButton job={job} />
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
        {props.footer}
      </tbody>
    </table>
  )
}
