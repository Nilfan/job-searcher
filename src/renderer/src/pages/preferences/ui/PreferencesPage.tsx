import type { PreferenceState } from '@contract/types'
import { ProfileInfo, ProfileView, usePreferences } from '@/entities/preference-profile'
import { AddPreference } from '@/features/add-preference'
import { BuildPreferences } from '@/features/build-preferences'
import { ClearPreferences } from '@/features/clear-preferences'
import { translateError, useI18n } from '@/shared/i18n'
import { PageTitle } from '@/shared/ui'

/**
 * Company and job preference profiles: state, build on request, the latest version, and the user's own
 * preferences (Stage 3.7) next to the generated ones.
 */
export function PreferencesPage() {
  const { t } = useI18n()
  const { states, error } = usePreferences()
  const anyBuilding = states.some((s) => s.building)

  const status = (s: PreferenceState) =>
    s.building ? (
      <span className="badge">{t('prefs.status.building')}</span>
    ) : !s.profile ? (
      <span className="badge">{t('prefs.status.none')}</span>
    ) : s.stale ? (
      <span className="badge warn">{t('prefs.status.stale')}</span>
    ) : (
      <span className="badge ok">{t('prefs.status.fresh')}</span>
    )

  return (
    <div className="section">
      <PageTitle title={t('prefs.title')} info={t('prefs.intro')} infoLabel={t('page.about')} />
      {error ? <div className="error-box">{translateError(t, error)}</div> : null}

      {states.map((s) => (
        <div key={s.kind} className="card preference-card">
          <h3>
            {t(`prefs.kind.${s.kind}`)}
            {status(s)}
          </h3>
          {s.stale && s.profile && <div className="warn-box">{t('prefs.staleHint')}</div>}
          <BuildPreferences
            state={s}
            otherBuilding={anyBuilding && !s.building}
            actions={
              <>
                <ClearPreferences state={s} anyBuilding={anyBuilding} />
                {s.profile && <ProfileInfo profile={s.profile} />}
              </>
            }
          />
          <ProfileView state={s} />
          <AddPreference state={s} />
        </div>
      ))}
    </div>
  )
}
