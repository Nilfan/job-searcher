import { countryCode, countryName } from '@contract/search/countries'
import type { JobFinding } from '@contract/search/result'
import { useI18n } from '@/shared/i18n'
import { formatDateTime, formatMoney } from '@/shared/lib'

const COMPONENT_LABELS = { base: 'base', bonus: 'bonus', equity: 'equity', total_compensation: 'TC', b2b_rate: 'B2B' }

/** Everything a search found out about one job, with sources. */
export function JobDetails({ f }: { f: JobFinding }) {
  const { t, locale, language } = useI18n()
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
      {f.countryTies.length > 0 && (
        <section>
          <h4>{t('details.countryTies')}</h4>
          {f.countryTies.map((tie, i) => (
            <div key={i}>
              <b>{countryName(countryCode(tie.country) ?? tie.country, language)}</b>: {t(`countryTie.${tie.result}`)}
              {tie.links.length > 0 && ` (${tie.links.map((l) => t(`countryTie.link.${l}`)).join(', ')})`}
              {tie.summary && ` — ${tie.summary}`}
            </div>
          ))}
        </section>
      )}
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
