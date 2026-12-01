import { useState } from 'react'
import { useDroppedJobs } from '@/entities/dropped-job'
import { RestoreDroppedButton } from '@/features/restore-dropped-job'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { PageTitle } from '@/shared/ui'

/** Jobs searches dropped, with the reason; any of them can be added to "Found jobs" by hand. */
export function DroppedPage() {
  const { t, locale } = useI18n()
  const items = useDroppedJobs()
  const [reason, setReason] = useState<string>('all')
  const [hideAdded, setHideAdded] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const reasons = [...new Set(items.map((d) => d.reason))]
  const visible = items.filter((d) => (reason === 'all' || d.reason === reason) && !(hideAdded && d.restoredJobId))

  return (
    <div className="section wide">
      <PageTitle title={t('dropped.title')} info={t('dropped.intro')} infoLabel={t('page.about')} />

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
                </td>
                <td className="small nowrap">
                  {t('dropped.seenTimes', { date: formatDateTime(d.lastSeenAt, locale), n: d.timesSeen })}
                </td>
                <td className="nowrap">
                  <RestoreDroppedButton job={d} onResult={setError} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
