import type { CompanyRecord } from '@contract/types'
import { useJobs } from '@/entities/job'
import { CompanyNoteEditor, CompanyRatingScale, CompanyRatingStars } from '@/features/rate-company'
import { JobRatingStars } from '@/features/rate-job'
import { CompanyListStatusEditor } from '@/features/set-company-list-status'
import { useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

/**
 * One company: my rating and note, what is known (with sources) and what is not, its status-list entry,
 * and the jobs linked to it. Company and job ratings are shown side by side but stay independent.
 */
export function CompanyCard(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t, locale } = useI18n()
  const c = props.company
  const { jobs } = useJobs()
  const linked = jobs.filter((j) => j.companyId === c.id)
  const known = (value: string | null) => value ?? <span className="unknown">{t('companies.unknown')}</span>
  const f = c.facts
  const nothingKnown =
    !c.website &&
    !c.product &&
    !c.industry &&
    !c.productType &&
    f.tasks.length + f.stack.length + f.hiringGeography.length + f.sources.length === 0

  return (
    <div className="card company-card">
      <h3>
        {c.name}
        <span className="badge">{t(`companyOrigin.${c.origin}`)}</span>
        {c.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
        {c.status && (
          <span className={`badge ${c.status === 'rejected' || c.status === 'excluded' ? 'bad' : ''}`}>
            {t(`companyStatus.${c.status}`)}
            {c.statusSource === 'jobs' && ` · ${t('companyStatus.auto')}`}
          </span>
        )}
      </h3>

      <section>
        <h4>{t('companyRating.title')}</h4>
        <CompanyRatingStars company={c} onResult={props.onResult} />
        <CompanyRatingScale />
        <CompanyNoteEditor key={c.id} company={c} onResult={props.onResult} />
      </section>

      <section>
        <h4>{t('companies.facts')}</h4>
        {nothingKnown && <p className="muted">{t('companies.nothingKnown')}</p>}
        <dl className="facts">
          <dt>{t('companies.website')}</dt>
          <dd>
            {c.website ? (
              <a href={c.website} target="_blank" rel="noreferrer">
                {c.website}
              </a>
            ) : (
              known(null)
            )}
          </dd>
          <dt>{t('companies.product')}</dt>
          <dd>{known(c.product)}</dd>
          <dt>{t('companies.industry')}</dt>
          <dd>{known(c.industry)}</dd>
          <dt>{t('companies.productType')}</dt>
          <dd>{known(c.productType)}</dd>
          <dt>{t('companies.tasks')}</dt>
          <dd>{f.tasks.length ? f.tasks.join('; ') : known(null)}</dd>
          <dt>{t('companies.stack')}</dt>
          <dd>
            {f.stack.length
              ? f.stack.map((s) => `${s.name}${s.confirmed ? ' ✓' : ` (${t('companies.unconfirmed')})`}`).join(', ')
              : known(null)}
          </dd>
          <dt>{t('companies.hiring')}</dt>
          <dd>{f.hiringGeography.length ? f.hiringGeography.map((g) => g.country).join(', ') : known(null)}</dd>
        </dl>
        {f.unknowns.length > 0 && (
          <p className="muted small">{t('companies.notFound', { fields: f.unknowns.join(', ') })}</p>
        )}
        {f.sources.length > 0 && (
          <ul className="sources small">
            {f.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.url}
                </a>{' '}
                — {formatDateTime(s.checkedAt, locale)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4>{t('companies.listTitle')}</h4>
        <CompanyListStatusEditor key={`${c.id}:${c.status}:${c.reason}`} company={c} onResult={props.onResult} />
      </section>

      <section>
        <h4>{t('companies.jobs', { n: linked.length })}</h4>
        {linked.length === 0 && <p className="muted">{t('companies.noJobs')}</p>}
        <ul className="linked-jobs">
          {linked.map((j) => (
            <li key={j.id}>
              <a href={j.url} target="_blank" rel="noreferrer">
                {j.title}
              </a>
              <span className={`badge validity ${j.validity}`}>{t(`validity.${j.validity}`)}</span>
              {j.status && <span className="badge">{t(`status.${j.status}`)}</span>}
              <JobRatingStars job={j} onResult={props.onResult} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
