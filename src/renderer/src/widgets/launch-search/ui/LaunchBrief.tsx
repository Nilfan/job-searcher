import type { ReactNode } from 'react'
import {
  areaConflicts,
  directionConflicts,
  directionText,
  runBlacklist,
  sentResumeText,
  usedAreas,
  usedPreferences,
  type LaunchChange,
  type LaunchPreview
} from '@contract/search/launch'
import { countryName, isCountryCode } from '@contract/search/countries'
import { useI18n } from '@/shared/i18n'

const place = (entry: string, language: 'en' | 'ru') => (isCountryCode(entry) ? countryName(entry, language) : entry)

/**
 * The brief of the second step (plans 5.5 and 7.11), drawn only from the validated snapshot the prompt was built
 * from: the concrete values of the run, one row each, with long lists collapsed; lifted restrictions and warnings.
 */
export function LaunchBrief({ preview, changes }: { preview: LaunchPreview; changes: LaunchChange[] }) {
  const { t, language, locale } = useI18n()
  const p = preview.params
  const dir = directionText(p.direction)
  const hard = p.criteria.hard
  const rules = [
    ...hard.requiredFrameworksAnyOf.map((x) => t('launch.brief.framework', { x })),
    ...hard.excludedSeniority,
    ...hard.excludedRoleTypes,
    ...hard.excludedDomains,
    ...hard.excludedCompanyCountries.map((c) => t('launch.brief.country', { x: place(c, language) }))
  ]
  const conflicts = dir ? directionConflicts(dir, hard) : []
  // Plan 4.4: areas that run into a hard rule. The rule keeps priority; the user decides.
  const areaHits = usedAreas(p).flatMap((a) => {
    const rules = areaConflicts(a, hard)
    return rules.length ? [`${a.name}: ${rules.join(', ')}`] : []
  })
  const lifted = changes.filter((c) => c.kind === 'banLifted' || c.kind === 'ruleRemoved')
  const companyPrefs = usedPreferences(p.companyPreferences)
  const jobPrefs = usedPreferences(p.jobPreferences)
  const areas = usedAreas(p)
  const excluded = runBlacklist(p)
  const resumeEdited = changes.some((c) => c.kind === 'resumeEdited')
  const summaryEdited = changes.some((c) => c.kind === 'summaryEdited')
  const source = (on: boolean, label: string, n?: number) => (
    <li className={on ? undefined : 'muted'}>
      {label}: {on ? (n === undefined ? t('launch.brief.on') : t('launch.brief.onN', { n })) : t('launch.brief.off')}
    </li>
  )
  const row = (label: string, value: ReactNode) => (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  )
  const list = (items: string[]) =>
    items.length > 0 && (
      <details className="small">
        <summary>{t('launch.brief.showList')}</summary>
        <ul>
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </details>
    )

  return (
    <section className="launch-brief" aria-label={t('launch.brief.title')}>
      <dl className="launch-brief-rows">
        {row(
          t('launch.brief.what'),
          dir ? (
            <span className="pre-line">{dir}</span>
          ) : p.direction.mode === 'free' ? (
            t('launch.brief.free')
          ) : (
            t('launch.brief.auto')
          )
        )}
        {row(t('launch.brief.where'), p.countries.map((c) => place(c, language)).join(', '))}
        {row(
          t('launch.brief.salaryLabel'),
          p.minSalary !== null
            ? t('launch.brief.salary', { n: p.minSalary.toLocaleString(locale), currency: p.currency })
            : t('launch.brief.noSalary')
        )}
        {row(t('launch.brief.limit'), t('launch.brief.limitText', { n: p.maxJobs }))}
        {row(
          t('launch.brief.modelAccount'),
          // Plan 8.2: the account the resume, wishes and rules are sent to.
          [
            t(p.provider === 'claude' ? 'provider.claude' : 'provider.openai'),
            p.model ?? t('launch.brief.modelDefault'),
            p.effort,
            p.language === 'ru' ? 'Русский' : 'English'
          ]
            .filter(Boolean)
            .join(' · ')
        )}
        {row(
          t('launch.brief.resume'),
          // Plan 9.1: which text is sent, and its exact length.
          p.resume
            ? p.resume.variant === 'summary'
              ? t(summaryEdited ? 'launch.brief.resumeSummaryEdited' : 'launch.brief.resumeSummary', {
                  n: sentResumeText(p.resume).length.toLocaleString(locale)
                })
              : t(resumeEdited ? 'launch.brief.resumeEdited' : 'launch.brief.resumeSaved', {
                  n: p.resume.text.length.toLocaleString(locale)
                })
            : t('launch.brief.none')
        )}
        {row(
          t('launch.brief.targetRoles'),
          hard.targetRoles.length ? hard.targetRoles.join('; ') : t('launch.brief.anyRole')
        )}
        {row(
          t('launch.brief.rules'),
          <>
            {rules.length ? rules.join('; ') : t('launch.brief.none')}
            {hard.mustNotClaim.length > 0 && (
              <div className="small muted">{t('launch.brief.neverClaim', { list: hard.mustNotClaim.join('; ') })}</div>
            )}
          </>
        )}
        {row(
          t('launch.brief.prefs'),
          <>
            <ul className="small launch-sources">
              {source(p.companyPreferences.use, t('launch.block.companyPreferences'), companyPrefs.length)}
              {source(p.jobPreferences.use, t('launch.block.jobPreferences'), jobPrefs.length)}
              {source(p.areas.use, t('launch.block.areas'), areas.length)}
              {source(p.seenJobs.include, t('launch.brief.seenJobs'), p.seenJobs.items.length)}
              {source(p.history.include, t('launch.brief.history'), p.history.items.length)}
            </ul>
            {list([
              ...companyPrefs.map((x) => `${t('launch.block.companyPreferences')}: ${x.text}`),
              ...jobPrefs.map((x) => `${t('launch.block.jobPreferences')}: ${x.text}`),
              ...areas.map((a) => `${t('launch.block.areas')}: ${a.name}`)
            ])}
          </>
        )}
        {row(
          t('launch.brief.excluded'),
          <>
            {t('launch.brief.ofTotal', { n: excluded.length, total: p.companies.length })}
            {list(excluded.map((c) => c.name))}
          </>
        )}
      </dl>
      {lifted.length > 0 && (
        <div className="warn-box small">
          <b>{t('launch.brief.lifted')}</b>
          <ul>
            {lifted.map((c, i) => (
              <li key={i}>{t(`launch.change.${c.kind}`, { detail: c.detail })}</li>
            ))}
          </ul>
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="warn-box small">{t('launch.conflicts', { rules: conflicts.join('; ') })}</div>
      )}
      {areaHits.length > 0 && (
        <div className="warn-box small">{t('launch.areaConflicts', { rules: areaHits.join('; ') })}</div>
      )}
      {(p.companyPreferences.use && p.companyPreferences.stale) || (p.jobPreferences.use && p.jobPreferences.stale) ? (
        <div className="warn-box small">{t('launch.profileStale')}</div>
      ) : null}
      {preview.savedChanged && <div className="warn-box small">{t('launch.savedChanged')}</div>}
    </section>
  )
}
