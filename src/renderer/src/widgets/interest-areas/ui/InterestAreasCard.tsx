import { InterestAreaList, useInterestAreas } from '@/entities/interest-area'
import { AddInterestArea } from '@/features/add-interest-area'
import { SuggestInterestAreas } from '@/features/suggest-interest-areas'
import { useProfile } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * "Interest areas" on About me (Stage 4): which industries and product areas to explore. Available without
 * ratings and without built preference profiles. Areas are added by hand (no model call) or picked from model
 * suggestions made from the saved resume and wishes (4.2–4.3); adding by hand never depends on the model.
 */
export function InterestAreasCard() {
  const { t } = useI18n()
  const { areas, error } = useInterestAreas()
  const active = areas?.filter((a) => a.active).length ?? 0
  const profile = useProfile()
  // Suggestions need something to ground them on: the saved resume, wishes, preferred roles or domains.
  const hasProfile = Boolean(
    profile &&
    (profile.resume ||
      profile.preferences.wishes.trim() ||
      profile.criteria.soft.preferredRoles.length ||
      profile.criteria.soft.interestingDomains.length)
  )

  return (
    <section className="card" aria-labelledby="interest-areas-title">
      <h3 id="interest-areas-title">
        {t('areas.title')}
        {areas && areas.length > 0 && (
          <span className="badge" title={t('areas.activeHint')}>
            {t('areas.activeCount', { active, total: areas.length })}
          </span>
        )}
      </h3>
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
          <SuggestInterestAreas hasProfile={hasProfile} />
        </>
      )}
    </section>
  )
}
