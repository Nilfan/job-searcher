import type { ProfileKind } from '@contract/search/feedback'
import type { PreferenceState } from '@contract/types'
import { ProfileInfo, ProfileView, usePreferences } from '@/entities/preference-profile'
import { AddPreference } from '@/features/add-preference'
import { BuildPreferences } from '@/features/build-preferences'
import { ClearPreferences } from '@/features/clear-preferences'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * One preference profile (company or job) with everything the user manages there: state and freshness, the build
 * on request, clearing, the latest version's conclusions and the user's own preferences (Stage 3.7). Shown on the
 * "Preferences" tab of Companies and of Found jobs (plan 7.4).
 */
export function PreferenceCard(props: {
  kind: ProfileKind
  /** Opens the list the profile is built from (plan 7.13: the hint of a disabled build links to it). */
  onOpenList?(): void
}) {
  const { t } = useI18n()
  const { states, error } = usePreferences()
  const state = states.find((s) => s.kind === props.kind)
  // Only one profile builds at a time: the other card's button waits while one runs.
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
    <div className="preference-panel">
      <p className="muted small">{t('prefs.intro')}</p>
      {error ? <div className="error-box">{translateError(t, error)}</div> : null}
      {state && (
        <div className="card preference-card">
          <h3>
            {t(`prefs.kind.${state.kind}`)}
            {status(state)}
          </h3>
          {state.stale && state.profile && <div className="warn-box">{t('prefs.staleHint')}</div>}
          <BuildPreferences
            state={state}
            otherBuilding={anyBuilding && !state.building}
            onOpenList={props.onOpenList}
            actions={
              <>
                <ClearPreferences state={state} anyBuilding={anyBuilding} />
                {state.profile && <ProfileInfo profile={state.profile} />}
              </>
            }
          />
          <ProfileView state={state} />
          <AddPreference state={state} />
        </div>
      )}
    </div>
  )
}
