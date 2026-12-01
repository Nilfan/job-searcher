import { Fragment, useState } from 'react'
import type { JobFinding } from '../../../shared/search/result'
import { JOB_STATUSES, type JobDateField, type JobRow, type JobStatus } from '../../../shared/types'
import { useI18n, type MessageKey } from '../i18n'
import { formatDateTime, formatMoney } from '../lib/format'

const COMPONENT_LABELS = { base: 'base', bonus: 'bonus', equity: 'equity', total_compensation: 'TC', b2b_rate: 'B2B' }

export function StatusSelect(props: { value: JobStatus | null; onChange(status: JobStatus | null): void }) {
  const { t } = useI18n()
  return (
    <select
      className={`status-select ${props.value ?? 'none'}`}
      value={props.value ?? ''}
      onChange={(e) => props.onChange((e.target.value || null) as JobStatus | null)}
    >
      <option value="">{t('status.none')}</option>
      {JOB_STATUSES.map((s) => (
        <option key={s} value={s}>
          {t(`status.${s}`)}
        </option>
      ))}
    </select>
  )
}

/** Day picker for applied/rejected dates (YYYY-MM-DD in the database). */
function DateCell(props: { value: string | null; onChange(date: string | null): void }) {
  const { t } = useI18n()
  return (
    <div className="date-cell">
      <input type="date" value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value || null)} />
      {props.value && (
        <button
          className="x"
          title={t('job.clearDate')}
          aria-label={t('job.clearDate')}
          onClick={() => props.onChange(null)}
        >
          ×
        </button>
      )}
    </div>
  )
}

function JobDetails({ f }: { f: JobFinding }) {
  const { t, locale } = useI18n()
  const source = (url: string) => (
    <a href={url} target="_blank" rel="noreferrer">
      {t('details.source')}
    </a>
  )
  return (
    <div className="details">
      <p className="summary">{f.summary}</p>
      <section>
        <h4>{t('details.countries')}</h4>
        {f.countryFits.map((c) => (
          <div key={c.country}>
            <b>{c.country}</b> — {t(`fit.${c.status}`)}: {c.reasons.join('; ') || '—'}
          </div>
        ))}
      </section>
      <section>
        <h4>{t('details.salary')}</h4>
        {f.salaries.length === 0 ? (
          <div className="muted">{t('details.salaryNone')}</div>
        ) : (
          f.salaries.map((s, i) => (
            <div key={i}>
              {formatMoney(s.min, s.currency, locale)} – {formatMoney(s.max, s.currency, locale)} / {s.period},{' '}
              {COMPONENT_LABELS[s.component]}, {s.country}, {t(`salarySource.${s.sourceKind}`)} ({source(s.sourceUrl)},{' '}
              {formatDateTime(s.checkedAt, locale)})
            </div>
          ))
        )}
      </section>
      <section>
        <h4>{t('details.workAuth')}</h4>
        <div>{t(`workAuth.${f.workAuthorization.status}`)}</div>
      </section>
      <section>
        <h4>{t('details.frontend')}</h4>
        <div>
          {t('details.frontendLine', {
            level: f.frontendShare.level,
            frameworks: f.frontendShare.frameworks.join(', ') || '—'
          })}
        </div>
        {f.productFit.userScenario && <div>{t('details.scenario', { scenario: f.productFit.userScenario })}</div>}
      </section>
      <section>
        <h4>{t('details.match')}</h4>
        {f.experienceMatch.matches.map((m, i) => (
          <div key={i}>
            ✓ {m.requirement} — {m.candidateExperience}
          </div>
        ))}
        {f.experienceMatch.gaps.map((g, i) => (
          <div key={i} className="gap">
            ✗ {g}
          </div>
        ))}
      </section>
      <section>
        <h4>{t('details.ukraine')}</h4>
        <div>
          {t(`ukraine.${f.ukraineTies.result}`)}
          {f.ukraineTies.summary && ` — ${f.ukraineTies.summary}`}
        </div>
      </section>
      <section>
        <h4>{t('details.liveness')}</h4>
        <div>
          {t(`liveness.${f.liveness.status}`)}: {f.liveness.reason}
        </div>
      </section>
      <section>
        <h4>{t('details.evidence')}</h4>
        {[...f.liveness.evidence, ...f.frontendShare.evidence, ...f.countryFits.flatMap((c) => c.evidence)].map(
          (e, i) => (
            <blockquote key={i}>
              «{e.quote}» — {source(e.url)}, {formatDateTime(e.checkedAt, locale)}
            </blockquote>
          )
        )}
      </section>
    </div>
  )
}

export function JobsTable(props: {
  jobs: JobRow[]
  /** Optional badge per row, e.g. "new" / "seen before" in a search run. */
  badge?(job: JobRow): MessageKey | null
  onStatus(id: number, status: JobStatus | null): void
  /** Applied/Rejected date columns; shown only in "Found jobs". */
  onDate?(id: number, field: JobDateField, date: string | null): void
}) {
  const showDates = Boolean(props.onDate)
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
              <tr className={job.status === 'not_suitable' ? 'row unsuitable' : 'row'}>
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
                  <StatusSelect value={job.status} onChange={(s) => props.onStatus(job.id, s)} />
                </td>
                {showDates && (
                  <td>
                    <DateCell value={job.appliedAt} onChange={(d) => props.onDate?.(job.id, 'appliedAt', d)} />
                  </td>
                )}
                {showDates && (
                  <td>
                    <DateCell value={job.rejectedAt} onChange={(d) => props.onDate?.(job.id, 'rejectedAt', d)} />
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
