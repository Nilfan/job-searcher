import { countryCode, countryName } from '@contract/search/countries'
import { compareSalary, salaryBasis, type SalaryBasis } from '@contract/search/salary-constants'
import type { JobRow, SalaryFact } from '@contract/types'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime, formatMoney } from '@/shared/lib'

/** The user's minimum salary (gross per year) and its currency; null = not set. */
export type SalaryWish = { minSalary: number | null; currency: string } | null

const COMPONENT_LABELS = { base: 'base', bonus: 'bonus', equity: 'equity', total_compensation: 'TC', b2b_rate: 'B2B' }
/** Posting first: the employer's own data is listed before any reference. */
const BASIS_ORDER: SalaryBasis[] = ['posting', 'comparable', 'regional', 'estimate']
const ordered = (facts: SalaryFact[]) =>
  [...facts].sort((a, b) => BASIS_ORDER.indexOf(salaryBasis(a.kind)) - BASIS_ORDER.indexOf(salaryBasis(b.kind)))

function useRange() {
  const { t, locale } = useI18n()
  return (s: SalaryFact) => {
    const money = (v: number | null) => formatMoney(v, s.currency, locale)
    const range =
      s.min !== null && s.max !== null && s.min !== s.max
        ? `${money(s.min)} – ${money(s.max)}`
        : s.min !== null && s.max === null
          ? t('salary.from', { amount: money(s.min) })
          : s.max !== null && s.min === null
            ? t('salary.upTo', { amount: money(s.max) })
            : money(s.min ?? s.max)
    return `${range} ${t(`salary.period.${s.period}`)}, ${COMPONENT_LABELS[s.component]}`
  }
}

function BasisBadge({ basis }: { basis: SalaryBasis }) {
  const { t } = useI18n()
  return (
    <span
      className={`badge salary-basis ${basis === 'posting' ? 'ok' : 'warn'}`}
      title={t(`salary.basisHint.${basis}`)}
    >
      {t(`salary.basis.${basis}`)}
    </span>
  )
}

function Verdict({ job, wish }: { job: JobRow; wish: SalaryWish }) {
  const { t } = useI18n()
  if (!wish) return null
  const c = compareSalary(job.salaries, wish)
  if (c.verdict === 'no_wish' || c.verdict === 'unknown') return null
  const tone = c.verdict === 'meets' ? 'ok' : c.verdict === 'below' ? 'bad' : 'warn'
  const text =
    c.verdict === 'uncertain'
      ? t(`salary.verdict.uncertain.${c.mismatch ?? 'currency'}`)
      : t(`salary.verdict.${c.verdict}`)
  const reference = c.basis !== 'posting' ? ` ${t('salary.verdict.reference')}` : ''
  return (
    <span className={`badge ${tone}`} title={t('salary.verdict.hint')}>
      {text}
      {reference}
    </span>
  )
}

/** One line in the jobs list: the strongest known amount with its basis, or that the salary is unknown. */
export function SalarySummary({ job, wish }: { job: JobRow; wish: SalaryWish }) {
  const { t } = useI18n()
  const range = useRange()
  const first = ordered(job.salaries)[0]
  if (!first)
    return (
      <div className="job-salary muted small">
        {job.salaryResearch?.outcome === 'insufficient' ? t('salary.insufficient') : t('salary.unknown')}
      </div>
    )
  return (
    <div className="job-salary small">
      {range(first)} <BasisBadge basis={salaryBasis(first.kind)} />
      {job.salaries.length > 1 && (
        <span className="muted"> {t('salary.more', { n: job.salaries.length - 1 })}</span>
      )}{' '}
      <Verdict job={job} wish={wish} />
    </div>
  )
}

/**
 * Every known amount with its basis, the compared role or sample, the source, quote and date, and the outcome of
 * the last salary research. A reference is never shown as the employer's offer.
 */
export function SalaryDetails({ job, wish }: { job: JobRow; wish: SalaryWish }) {
  const { t, locale, language } = useI18n()
  const range = useRange()
  const research = job.salaryResearch
  return (
    <section>
      <h4>{t('details.salary')}</h4>
      {job.salaries.length === 0 && (
        <div className="muted">
          {research?.outcome === 'insufficient' ? t('salary.insufficient') : t('salary.unknown')}
        </div>
      )}
      {ordered(job.salaries).map((s) => {
        const basis = salaryBasis(s.kind)
        const code = countryCode(s.country)
        return (
          <div key={s.id} className="salary-fact">
            <div>
              <b>{range(s)}</b>, {code ? countryName(code, language) : s.country}
              {s.level && `, ${s.level}`} <BasisBadge basis={basis} />
              {s.confidence && <span className="muted small"> {t(`salary.confidence.${s.confidence}`)}</span>}
            </div>
            {basis !== 'posting' && <div className="muted small">{t('salary.notOffer')}</div>}
            {s.basis?.comparison && <div className="small">{t('salary.comparison', { text: s.basis.comparison })}</div>}
            {s.basis?.sample && <div className="small">{t('salary.sample', { text: s.basis.sample })}</div>}
            {s.basis?.differences && (
              <div className="small">{t('salary.differences', { text: s.basis.differences })}</div>
            )}
            {s.basis?.publishedAt && (
              <div className="small">{t('salary.publishedAt', { date: s.basis.publishedAt })}</div>
            )}
            <blockquote>
              {s.quote ? `«${s.quote}» — ` : ''}
              {s.sources.map((src, i) => (
                <a key={i} href={src.url} target="_blank" rel="noreferrer">
                  {t('details.source')}
                </a>
              ))}
              , {t('salary.checkedAt', { date: formatDateTime(s.checkedAt, locale) })}
            </blockquote>
          </div>
        )
      })}
      <Verdict job={job} wish={wish} />
      {research && (
        <div className="muted small">
          {t(`salary.research.${research.outcome}`, { date: formatDateTime(research.at, locale) })}
          {research.message &&
            ` ${research.message.startsWith('E:') ? translateError(t, research.message) : research.message}`}
        </div>
      )}
    </section>
  )
}
