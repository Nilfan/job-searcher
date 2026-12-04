import { isBlacklisted } from '@contract/search/request'
import type { CompanyRecord } from '@contract/types'
import { CompletenessBadge } from '@/entities/company'
import { useJobs } from '@/entities/job'
import { DeleteCompanyButton } from '@/features/delete-record'
import { EditBasicInfo } from '@/features/edit-company-info'
import { QueueBasicInfoButton } from '@/features/fill-company-info'
import { CompanyNoteEditor, CompanyRatingScale, CompanyRatingStars } from '@/features/rate-company'
import { JobRatingStars } from '@/features/rate-job'
import { CompanyListStatusEditor } from '@/features/set-company-list-status'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { FieldInfo } from '@/shared/ui'

/**
 * One company: my rating and note, what is known (with sources) and what is not, its status,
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
    !c.website && !c.product && !c.industry && !c.productType && !c.description && f.stack.length === 0
  /** Which sources back a field, or "entered by you". */
  const sourceOf = (field: string) => {
    const fs = f.fieldSources.find((x) => x.field === field)
    if (!fs) return null
    if (fs.origin === 'user') return <span className="muted small"> · {t('companies.byUser')}</span>
    return fs.urls.map((u, n) => (
      <a key={u} className="small source-link" href={u} target="_blank" rel="noreferrer" title={u}>
        [{n + 1}]
      </a>
    ))
  }
  const last = c.lastFill

  return (
    <div className="card company-card">
      <h3>
        {c.name}
        <span className="badge">{t(`companyOrigin.${c.origin}`)}</span>
        {c.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
        <span className={`badge ${isBlacklisted(c.status) ? 'bad' : ''}`} title={t(`companyStatus.${c.status}Hint`)}>
          {t(`companyStatus.${c.status}`)}
          {c.statusSource === 'jobs' && ` · ${t('companyStatus.auto')}`}
        </span>
        {c.nameAmbiguous && (
          <span className="badge" title={t('companies.nameAmbiguous')}>
            {t('companies.nameAmbiguousBadge')}
          </span>
        )}
      </h3>
      {c.watch && (
        // Stage 8: kept for watching by a search: it fits, but had no matching open role.
        <div className="watch-box small">
          <b>{t('companies.watching')}</b> — {c.watch.reason || t('companies.watchingHint')}{' '}
          <span className="muted">({formatDateTime(c.watch.at, locale)})</span>
        </div>
      )}

      <section>
        {/* Plan 7.14: the meaning of every star is behind the (i) right of the label, not always on screen. */}
        <h4 className="label-with-info">
          {t('companyRating.title')}
          <FieldInfo field={t('companyRating.title')} text={<CompanyRatingScale />} />
        </h4>
        <CompanyRatingStars company={c} onResult={props.onResult} />
        <CompanyNoteEditor key={c.id} company={c} onResult={props.onResult} />
      </section>

      <section>
        <h4>
          {t('companies.facts')} <CompletenessBadge company={c} />
        </h4>
        {nothingKnown && <p className="muted">{t('companies.nothingKnown')}</p>}
        {last && last.outcome !== 'filled' && (
          <div className={last.outcome === 'error' ? 'error-box' : 'warn-box'}>
            <div>
              {t(`fill.state.${last.outcome}` as MessageKey)} · {formatDateTime(last.at, locale)}
            </div>
            {last.outcome === 'error' ? (
              <div className="small">{translateError(t, last.message)}</div>
            ) : (
              last.outcome !== 'partial' && last.message && <div className="small">{last.message}</div>
            )}
            {last.candidates.length > 0 && (
              <ul className="small">
                {last.candidates.map((x) => (
                  <li key={x.name}>
                    {x.name}
                    {x.website && (
                      <>
                        {' — '}
                        <a href={x.website} target="_blank" rel="noreferrer">
                          {x.website}
                        </a>
                      </>
                    )}
                    {x.note && <span className="muted"> — {x.note}</span>}
                  </li>
                ))}
              </ul>
            )}
            {last.outcome === 'needs_clarification' && <div className="small">{t('fill.clarifyHint')}</div>}
          </div>
        )}
        <dl className="facts">
          <dt>{t('companies.field.website')}</dt>
          <dd>
            {c.website ? (
              <a href={c.website} target="_blank" rel="noreferrer">
                {c.website}
              </a>
            ) : (
              known(null)
            )}
            {c.website && sourceOf('website')}
          </dd>
          <dt>{t('companies.field.product')}</dt>
          <dd>
            {known(c.product)}
            {c.product && sourceOf('product')}
          </dd>
          <dt>{t('companies.field.industry')}</dt>
          <dd>
            {known(c.industry)}
            {c.industry && sourceOf('industry')}
          </dd>
          <dt>{t('companies.field.productType')}</dt>
          <dd>
            {known(c.productType)}
            {c.productType && sourceOf('productType')}
          </dd>
          <dt>{t('companies.field.description')}</dt>
          <dd>
            {known(c.description)}
            {c.description && sourceOf('description')}
          </dd>
          <dt>{t('companies.stack')}</dt>
          <dd>
            {f.stack.length ? (
              f.stack.map((x, n) => (
                <span key={x.name}>
                  {n > 0 && ', '}
                  {x.name}
                  {x.confirmed ? ' ✓' : ` (${t('companies.unconfirmed')})`}
                  {x.evidence.map((e, k) => (
                    <a
                      key={k}
                      className="small source-link"
                      href={e.url}
                      target="_blank"
                      rel="noreferrer"
                      title={`“${e.quote}”`}
                    >
                      [{k + 1}]
                    </a>
                  ))}
                </span>
              ))
            ) : (
              <span className="unknown">{t('companies.stackUnknown')}</span>
            )}
          </dd>
        </dl>
        {f.unknowns.length > 0 && (
          <p className="muted small">{t('companies.notFound', { fields: f.unknowns.join(', ') })}</p>
        )}
        {f.sources.length > 0 && (
          <ul className="sources small">
            {f.sources.map((src) => (
              <li key={src.url}>
                <a href={src.url} target="_blank" rel="noreferrer">
                  {src.url}
                </a>{' '}
                — {formatDateTime(src.checkedAt, locale)}
              </li>
            ))}
          </ul>
        )}
        {/* Plan 7.14: editing by hand, and below it the queue for the batch fill (the list checkbox of this company). */}
        <div className="basic-info-actions">
          <EditBasicInfo key={c.id} company={c} />
          <QueueBasicInfoButton company={c} />
        </div>
      </section>

      <section>
        <h4>{t('companies.listTitle')}</h4>
        <CompanyListStatusEditor key={`${c.id}:${c.status}`} company={c} onResult={props.onResult} />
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

      <section className="danger-zone">
        <DeleteCompanyButton company={c} linkedJobs={linked.length} />
      </section>
    </div>
  )
}
