import {
  areaConflicts,
  directionConflicts,
  directionText,
  runBlacklist,
  usedAreas,
  usedPreferences,
  type LaunchChange,
  type LaunchPreview
} from '@contract/search/launch'
import { countryName, isCountryCode } from '@contract/search/countries'
import { useI18n } from '@/shared/i18n'

const place = (entry: string, language: 'en' | 'ru') => (isCountryCode(entry) ? countryName(entry, language) : entry)

/**
 * The short brief before confirming (plan 5.5), drawn only from the validated snapshot the prompt was built from:
 * what is searched, where, with which rules and limit, which sources are on, what was lifted, and warnings.
 */
export function LaunchBrief({ preview, changes }: { preview: LaunchPreview; changes: LaunchChange[] }) {
  const { t, language } = useI18n()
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
  const source = (on: boolean, label: string, n?: number) => (
    <li className={on ? undefined : 'muted'}>
      {label}: {on ? (n === undefined ? t('launch.brief.on') : t('launch.brief.onN', { n })) : t('launch.brief.off')}
    </li>
  )
  return (
    <section className="launch-brief" aria-labelledby="launch-brief-title">
      <h4 id="launch-brief-title">{t('launch.brief.title')}</h4>
      <p>
        <b>{t('launch.brief.what')}</b> {dir ? <span className="pre-line">{dir}</span> : t('launch.brief.auto')}
      </p>
      <p>
        <b>{t('launch.brief.where')}</b> {p.countries.map((c) => place(c, language)).join(', ')}
        {p.criteria.soft.preferredRoles.length > 0 &&
          ` · ${t('launch.brief.roles', { roles: p.criteria.soft.preferredRoles.join(', ') })}`}
        {p.minSalary !== null && ` · ${t('launch.brief.salary', { n: p.minSalary, currency: p.currency })}`}
      </p>
      <p>
        <b>{t('launch.brief.limit')}</b> {t('launch.brief.limitText', { n: p.maxJobs })}
      </p>
      <p>
        <b>{t('launch.brief.rules')}</b> {rules.length ? rules.join('; ') : t('launch.brief.none')}
        {` · ${t('launch.brief.blacklist', { n: runBlacklist(p).length, total: p.companies.length })}`}
      </p>
      <ul className="small launch-sources">
        {source(Boolean(p.resume?.include), t('launch.block.resume'))}
        {source(
          p.companyPreferences.use,
          t('launch.block.companyPreferences'),
          usedPreferences(p.companyPreferences).length
        )}
        {source(p.jobPreferences.use, t('launch.block.jobPreferences'), usedPreferences(p.jobPreferences).length)}
        {source(p.areas.use, t('launch.block.areas'), usedAreas(p).length)}
        {source(p.seenJobs.include, t('launch.brief.seenJobs'), p.seenJobs.items.length)}
        {source(p.history.include, t('launch.brief.history'), p.history.items.length)}
      </ul>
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
