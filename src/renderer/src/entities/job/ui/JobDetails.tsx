import { countryCode, countryName } from '@contract/search/countries'
import type { JobRow } from '@contract/types'
import { useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { SalaryDetails, type SalaryWish } from './JobSalary'
import { AssessmentDetails } from './JobAssessment'

/** Brief fields the app itself lists as unknown; anything else in `unknowns` is the search's own words. */
const BRIEF_FIELDS = [
  'role',
  'level',
  'product',
  'team',
  'autonomy',
  'locations',
  'techStack',
  'responsibilities',
  'frontendTasks',
  'requirements',
  'conditions',
  'frontendBackend'
] as const
const isBriefField = (u: string): u is (typeof BRIEF_FIELDS)[number] => (BRIEF_FIELDS as readonly string[]).includes(u)

/** Everything known about one job, with sources: the search finding, the brief and the salary information. */
export function JobDetails({ job, wish }: { job: JobRow; wish: SalaryWish }) {
  const { t, locale, language } = useI18n()
  const f = job.finding
  const b = job.brief
  const source = (url: string) => (
    <a href={url} target="_blank" rel="noreferrer">
      {t('details.source')}
    </a>
  )
  const unknowns = b?.unknowns.filter((u) => u !== 'salary') ?? []
  return (
    <div className="details">
      <p className="summary">{f.summary}</p>
      {/* Plan 4.8: where a job added by URL came from: the link given, the official page, the account and model. */}
      {job.importOrigin && (
        <p className="muted small job-origin">
          {t('jobImport.origin', {
            date: formatDateTime(job.importOrigin.importedAt, locale),
            account: t(job.importOrigin.provider === 'claude' ? 'provider.claude' : 'provider.openai'),
            model: job.importOrigin.model
              ? `, ${job.importOrigin.model}${job.importOrigin.effort ? ` · ${job.importOrigin.effort}` : ''}`
              : ''
          })}{' '}
          <a href={job.importOrigin.sourceUrl} target="_blank" rel="noreferrer">
            {job.importOrigin.sourceUrl}
          </a>
          {job.importOrigin.appSource && (
            <>
              {' '}
              {t('jobImport.originApi', { date: formatDateTime(job.importOrigin.appSource.fetchedAt, locale) })}{' '}
              <span className="mono">{job.importOrigin.appSource.apiUrl}</span>
            </>
          )}
          {job.importOrigin.officialUrl !== job.importOrigin.sourceUrl && (
            <>
              {' '}
              {t('jobImport.official')}{' '}
              <a href={job.importOrigin.officialUrl} target="_blank" rel="noreferrer">
                {job.importOrigin.officialUrl}
              </a>
            </>
          )}
        </p>
      )}
      <AssessmentDetails job={job} />
      {b && (
        <section className="job-brief">
          <h4>{t('brief.title')}</h4>
          {b.level && <div>{t('brief.level', { text: b.level })}</div>}
          {b.team && <div>{t('brief.team', { text: b.team })}</div>}
          {b.responsibilities.length > 0 && (
            <div>
              {t('brief.responsibilities')}
              <ul>
                {b.responsibilities.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          {b.conditions.length > 0 && <div>{t('brief.conditions', { text: b.conditions.join('; ') })}</div>}
          {unknowns.length > 0 && (
            <div className="muted small">
              {t('brief.unknowns', {
                text: unknowns.map((u) => (isBriefField(u) ? t(`brief.field.${u}`) : u)).join(', ')
              })}
            </div>
          )}
        </section>
      )}
      <section>
        <h4>{t('details.countries')}</h4>
        {f.countryFits.map((c) => (
          <div key={c.country}>
            <b>{c.country}</b> — {t(`fit.${c.status}`)}: {c.reasons.join('; ') || '—'}
          </div>
        ))}
      </section>
      <SalaryDetails job={job} wish={wish} />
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
