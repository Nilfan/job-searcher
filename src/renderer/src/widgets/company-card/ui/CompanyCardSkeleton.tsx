import { useI18n, type MessageKey } from '@/shared/i18n'

const bar = (width: string) => <span className="skeleton-bar" style={{ width }} />

/**
 * Placeholder in place of the company card while no company is chosen: the shape of the card, greyed out,
 * with one line saying what to do. Static (not a loading shimmer): nothing is being loaded.
 */
export function CompanyCardSkeleton() {
  const { t } = useI18n()
  const section = (title: MessageKey, rows: string[]) => (
    <section aria-hidden="true">
      <h4>{t(title)}</h4>
      {rows.map((w, n) => (
        <div key={n} className="skeleton-row">
          {bar(w)}
        </div>
      ))}
    </section>
  )
  return (
    <div className="card company-card skeleton">
      <p className="skeleton-hint">{t('companies.pick')}</p>
      <div className="skeleton-title" aria-hidden="true">
        {bar('45%')}
        {bar('70px')}
      </div>
      {section('companyRating.title', ['96px', '60%'])}
      <section aria-hidden="true">
        <h4>{t('companies.facts')}</h4>
        <dl className="facts">
          {(['website', 'product', 'industry', 'productType', 'description'] as const).map((f, n) => (
            <div key={f} className="skeleton-fact">
              <dt>{t(`companies.field.${f}`)}</dt>
              <dd>{bar(['55%', '40%', '35%', '30%', '85%'][n])}</dd>
            </div>
          ))}
        </dl>
      </section>
      {section('companies.listTitle', ['140px'])}
      <section aria-hidden="true">
        <h4>{t('companies.jobs', { n: '…' })}</h4>
        <div className="skeleton-row">{bar('70%')}</div>
        <div className="skeleton-row">{bar('50%')}</div>
      </section>
    </div>
  )
}
