import { useEffect, useState } from 'react'
import type { JobDateField, JobRow, JobStatus } from '../../../shared/types'
import { JobsTable } from '../components/JobsTable'
import { translateError, useI18n } from '../i18n'

type Filter = 'all' | 'none' | 'applied' | 'interview' | 'rejected'

export function JobsSection(props: { version: number }) {
  const { t } = useI18n()
  const [jobs, setJobs] = useState<JobRow[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  /** Unsuitable jobs are hidden by default; this is separate from the status filter. */
  const [showUnsuitable, setShowUnsuitable] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const load = () => window.api.jobs.list().then(setJobs, (e: unknown) => setError(translateError(t, e)))
    void load()
    const id = window.api.onEvent((e) => {
      if (e.type === 'jobs_changed' || e.type === 'search_finished') void load()
    })
    return () => window.api.offEvent(id)
  }, [props.version, t])

  async function run(action: Promise<JobRow[]>) {
    setError(null)
    try {
      setJobs(await action)
    } catch (e) {
      setError(translateError(t, e))
    }
  }
  const onStatus = (id: number, status: JobStatus | null) => void run(window.api.jobs.setStatus(id, status))
  const onDate = (id: number, field: JobDateField, date: string | null) =>
    void run(window.api.jobs.setDate(id, field, date))

  const unsuitable = jobs.filter((j) => j.status === 'not_suitable').length
  const pool = showUnsuitable ? jobs : jobs.filter((j) => j.status !== 'not_suitable')
  const matches = (j: JobRow, f: Filter) => f === 'all' || (f === 'none' ? j.status === null : j.status === f)
  const visible = pool.filter((j) => matches(j, filter))
  const label = (f: Filter) => {
    const n = pool.filter((j) => matches(j, f)).length
    if (f === 'all') return t('jobs.filterAll', { n })
    if (f === 'none') return t('jobs.filterNone', { n })
    return `${t(`status.${f}`)} (${n})`
  }

  return (
    <div className="section wide">
      <h2>{t('jobs.title')}</h2>
      <p className="muted">{t('jobs.intro')}</p>

      <div className="toolbar">
        <div className="tabs">
          {(['all', 'none', 'applied', 'interview', 'rejected'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {label(f)}
            </button>
          ))}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={showUnsuitable} onChange={(e) => setShowUnsuitable(e.target.checked)} />
          {t('jobs.showUnsuitable', { n: unsuitable })}
        </label>
      </div>

      {error && <div className="error-box">{error}</div>}
      {jobs.length === 0 && <p className="muted">{t('jobs.empty')}</p>}
      {jobs.length > 0 && pool.length === 0 && <p className="muted">{t('jobs.allHidden')}</p>}

      {visible.length > 0 && <JobsTable jobs={visible} onStatus={onStatus} onDate={onDate} />}
    </div>
  )
}
