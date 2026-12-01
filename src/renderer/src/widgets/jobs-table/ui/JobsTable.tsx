import { Fragment, useState } from 'react'
import type { JobRow } from '@contract/types'
import { JobDetails } from '@/entities/job'
import { JobNoteEditor, JobRatingStars } from '@/features/rate-job'
import { JobDateCell, JobStatusSelect } from '@/features/set-job-status'
import { JobValiditySelect } from '@/features/set-job-validity'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

export function JobsTable(props: {
  jobs: JobRow[]
  /** Optional badge per row, e.g. "new" / "seen before" in a search run. */
  badge?(job: JobRow): MessageKey | null
  /** Applied/Rejected date columns; shown only in "Found jobs". */
  showDates?: boolean
  /** Result of a status or date change made in the table: null on success, else the error. */
  onResult(error: unknown): void
}) {
  const showDates = Boolean(props.showDates)
  const columns = showDates ? 6 : 4
  const { t, locale } = useI18n()
  const [open, setOpen] = useState<Set<number>>(new Set())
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
          <th>{t('col.stack')}</th>
          <th>{t('col.status')}</th>
          {showDates && <th>{t('col.applied')}</th>}
          {showDates && <th>{t('col.rejected')}</th>}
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
                className={
                  job.status === 'not_suitable' || job.validity === 'closed' || job.validity === 'not_found'
                    ? 'row unsuitable'
                    : 'row'
                }
              >
                <td className="job-cell">
                  <a className="job-title" href={job.url} target="_blank" rel="noreferrer">
                    {job.title}
                  </a>
                  {badge && <span className="badge">{t(badge)}</span>}
                  {job.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
                  {job.addedManually && <span className="badge warn">{t('job.addedManually')}</span>}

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
                  <div className="fits">
                    {f.countryFits.map((c) => (
                      <span key={c.country} className={`fit ${c.status}`} title={c.reasons.join('\n')}>
                        {c.country}: {t(`fit.${c.status}`)}
                      </span>
                    ))}
                  </div>
                  <div className="muted small">
                    {f.locations.map((l) => l.text).join(' · ') || t('job.noLocation')} ·{' '}
                    {t('job.foundAt', { date: formatDateTime(job.firstSeenAt, locale) })}
                  </div>
                </td>
                <td>
                  <div className="chips">
                    {job.techStack.map((s) => (
                      <span key={s} className="chip">
                        {s}
                      </span>
                    ))}
                  </div>
                </td>
                <td>
                  <JobStatusSelect job={job} onResult={props.onResult} />
                </td>
                {showDates && (
                  <td>
                    <JobDateCell job={job} field="appliedAt" onResult={props.onResult} />
                  </td>
                )}
                {showDates && (
                  <td>
                    <JobDateCell job={job} field="rejectedAt" onResult={props.onResult} />
                  </td>
                )}
                <td>
                  <button className="link" onClick={() => toggle(job.id)}>
                    {isOpen ? t('job.hideDetails') : t('job.details')}
                  </button>
                </td>
              </tr>
              {isOpen && (
                <tr className="details-row">
                  <td colSpan={columns}>
                    <div className="job-feedback">
                      <JobValiditySelect job={job} onResult={props.onResult} />
                      <JobNoteEditor key={job.id} job={job} onResult={props.onResult} />
                    </div>
                    <JobDetails f={f} />
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}
