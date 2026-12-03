import { useState } from 'react'
import type { DroppedJob } from '@contract/types'
import { useDroppedJobs } from '@/entities/dropped-job'
import { LiftCompanyExclusion, RestoreDroppedButton } from '@/features/restore-dropped-job'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

/**
 * Jobs searches dropped, with the reason; any of them can be added to "Found jobs" by hand. The "Dropped jobs" tab
 * of Jobs (plan 7.4 addendum); after a job is added, a notice offers to open Found jobs (`onOpenFound`).
 */
export function DroppedJobsList(props: { onOpenFound(): void }) {
  const { t, locale } = useI18n()
  const items = useDroppedJobs()
  const [reason, setReason] = useState<string>('all')
  // Returned jobs are history, not current drops: hidden unless asked for (Stage 3.9).
  const [hideAdded, setHideAdded] = useState(true)
  const [error, setError] = useState<unknown>(null)
  /** A job was just added to Found jobs from here: offer to open it there. */
  const [restored, setRestored] = useState(false)

  const reasons = [...new Set(items.map((d) => d.reason))]
  const visible = items.filter((d) => (reason === 'all' || d.reason === reason) && !(hideAdded && d.restoredJobId))

  return (
    <div className="dropped-jobs">
      <p className="muted small">{t('dropped.intro')}</p>
      {restored && (
        <div className="info-box notice-row" role="status">
          <span>{t('dropped.restoredNotice')}</span>
          <button className="link small" onClick={props.onOpenFound}>
            {t('dropped.openFound')}
          </button>
          <button className="link small" onClick={() => setRestored(false)}>
            {t('dropped.noticeClose')}
          </button>
        </div>
      )}

      {items.length > 0 && (
        <div className="toolbar">
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="all">{t('dropped.allReasons', { n: items.length })}</option>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {t(`reason.${r}`)} ({items.filter((d) => d.reason === r).length})
              </option>
            ))}
          </select>
          <label className="checkbox">
            <input type="checkbox" checked={hideAdded} onChange={(e) => setHideAdded(e.target.checked)} />
            {t('dropped.hideAdded')}
          </label>
        </div>
      )}

      {error ? <div className="error-box">{translateError(t, error, locale)}</div> : null}
      {items.length === 0 && <p className="muted">{t('dropped.empty')}</p>}

      {visible.length > 0 && (
        <div className="table-x">
          <table className="jobs-table">
            <thead>
              <tr>
                <th>{t('col.job')}</th>
                <th>{t('col.stack')}</th>
                <th>{t('dropped.reason')}</th>
                <th>{t('dropped.seen')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr key={d.id} className={d.restoredJobId ? 'row restored' : 'row'}>
                  <td className="job-cell">
                    {d.url ? (
                      <a className="job-title" href={d.url} target="_blank" rel="noreferrer">
                        {d.title ?? d.company}
                      </a>
                    ) : (
                      <span className="job-title plain">{d.title ?? d.company}</span>
                    )}
                    <div className="job-company">{d.company}</div>
                    {d.locations.length > 0 && <div className="muted small">{d.locations.join(' · ')}</div>}
                    {d.summary && <div className="small job-summary">{d.summary}</div>}
                  </td>
                  <td>
                    <div className="chips">
                      {d.techStack.map((s) => (
                        <span key={s} className="chip">
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="reason-cell">
                    <span className="reason-tag">{t(`reason.${d.reason}`)}</span>
                    <div className="small">{d.details}</div>
                    {d.reason === 'company_on_list' && !d.restoredJobId && <ListStatusNow job={d} />}
                  </td>
                  <td className="small nowrap">
                    {t('dropped.seenTimes', { date: formatDateTime(d.lastSeenAt, locale), n: d.timesSeen })}
                  </td>
                  <td className="nowrap">
                    <RestoreDroppedButton job={d} onResult={setError} onRestored={() => setRestored(true)} />
                    {d.reason === 'company_on_list' && !d.restoredJobId && (
                      <LiftCompanyExclusion job={d} all={items} onRestored={() => setRestored(true)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/**
 * Whether the list status that dropped the job still holds, and who set it: a status set by hand can be lifted
 * here; one that follows the application statuses changes with them; a lifted one no longer drops the company.
 */
function ListStatusNow({ job }: { job: DroppedJob }) {
  const { t } = useI18n()
  const c = job.companyNow
  if (!c || (c.status !== 'rejected' && c.status !== 'excluded'))
    return <div className="small muted">{t('dropped.listLifted')}</div>
  return (
    <div className="small warn">
      {t(c.statusSource === 'jobs' ? 'dropped.listFromJobs' : 'dropped.listStill', {
        status: t(`companyStatus.${c.status}`)
      })}
    </div>
  )
}
