import { useState } from 'react'
import { InterestAreaList, useInterestAreas } from '@/entities/interest-area'
import { AddInterestArea } from '@/features/add-interest-area'
import { SuggestInterestAreas } from '@/features/suggest-interest-areas'
import { setProfile, useProfile } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * "Interest areas" on About me (Stage 4): which industries and product areas to explore. Available without
 * ratings and without built preference profiles. Areas are added by hand (no model call) or from model suggestions
 * made from the saved resume and wishes, one by one (plan 7.10); adding by hand never depends on the model.
 * Content only: the page puts it in a collapsible block.
 */
export function InterestAreasCard() {
  const { t } = useI18n()
  const { areas, error } = useInterestAreas()
  const profile = useProfile()
  // Suggestions need something to ground them on: the saved resume, wishes or target roles.
  const hasProfile = Boolean(
    profile && (profile.resume || profile.preferences.wishes.trim() || profile.criteria.hard.targetRoles.length)
  )

  return (
    <>
      <p className="muted small">{t('areas.intro')}</p>
      {/* Plan 7.6: not part of the About me draft, so the page's Save does not cover it. */}
      <p className="muted small">{t('areas.savedAtOnce')}</p>

      {error !== null && <div className="error-box">{translateError(t, error)}</div>}
      {areas === null && error === null && <p className="muted small">{t('profile.loading')}</p>}
      {areas !== null && areas.length === 0 && <p className="empty-note">{t('areas.empty')}</p>}
      {areas !== null && areas.length > 0 && <InterestAreaList areas={areas} />}

      {areas !== null && (
        <>
          <AddInterestArea />
          <SuggestInterestAreas hasProfile={hasProfile} areaNames={areas.map((a) => a.name)} />
          {profile && profile.domainsToOffer.length > 0 && <RetiredDomains domains={profile.domainsToOffer} />}
        </>
      )}
    </>
  )
}

/** "Active n of m" next to the block title. */
export function InterestAreasBadge() {
  const { t } = useI18n()
  const { areas } = useInterestAreas()
  if (!areas || areas.length === 0) return null
  const active = areas.filter((a) => a.active).length
  return (
    <span className="badge" title={t('areas.activeHint')}>
      {t('areas.activeCount', { active, total: areas.length })}
    </span>
  )
}

/**
 * Plan 7.10: the former "Interesting product domains" are no longer rules and are not sent to the search. They are
 * offered here as interest areas, one by one; nothing is added without a click, and an existing area is not added
 * twice. "Do not offer again" keeps them only as history.
 */
function RetiredDomains({ domains }: { domains: string[] }) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<Parameters<typeof setProfile>[0]>) => {
    setError(null)
    try {
      setProfile(await action())
    } catch (e) {
      setError(translateError(t, e))
    }
  }
  return (
    <div className="retired-domains">
      <h4>{t('areas.retired.title')}</h4>
      <p className="muted small">{t('areas.retired.hint')}</p>
      {error && <div className="error-box small">{error}</div>}
      <ul>
        {domains.map((d) => (
          <li key={d}>
            <span>{d}</span>
            <button className="small" onClick={() => void run(() => window.api.profile.adoptRetiredDomain(d))}>
              {t('areas.addToInterests')}
            </button>
          </li>
        ))}
      </ul>
      <button className="link small" onClick={() => void run(() => window.api.profile.dismissRetiredDomains())}>
        {t('areas.retired.dismiss')}
      </button>
    </div>
  )
}
