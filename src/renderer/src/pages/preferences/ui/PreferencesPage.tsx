import type { PreferenceState } from '@contract/types'
import { ProfileView, usePreferences } from '@/entities/preference-profile'
import { BuildPreferences } from '@/features/build-preferences'
import { translateError, useI18n } from '@/shared/i18n'

/** Company and job preference profiles: state, build on request, and the latest version. */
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
      <h2>{t('prefs.title')}</h2>
      <p className="muted">{t('prefs.intro')}</p>
      {error ? <div className="error-box">{translateError(t, error)}</div> : null}

      {states.map((s) => (
        <div key={s.kind} className="card preference-card">
          <h3>
            {t(`prefs.kind.${s.kind}`)}
            {status(s)}
          </h3>
          {s.stale && s.profile && <div className="warn-box">{t('prefs.staleHint')}</div>}
          <BuildPreferences state={s} otherBuilding={anyBuilding && !s.building} />
          {s.profile && <ProfileView profile={s.profile} />}
        </div>
      ))}
    </div>
  )
}
