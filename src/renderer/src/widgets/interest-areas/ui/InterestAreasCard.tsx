import { InterestAreaList, useInterestAreas } from '@/entities/interest-area'
import { AddInterestArea } from '@/features/add-interest-area'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * "Interest areas" on About me (Stage 4): which industries and product areas to explore. Available without
 * ratings and without built preference profiles; areas are added by hand here, with no model call.
 */
export function InterestAreasCard() {
  const { t } = useI18n()
  const { areas, error } = useInterestAreas()
  const active = areas?.filter((a) => a.active).length ?? 0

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

      {areas !== null && <AddInterestArea />}
    </section>
  )
}
