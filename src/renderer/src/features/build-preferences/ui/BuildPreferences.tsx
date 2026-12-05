import { useState, type ReactNode } from 'react'
import type { PreferenceState } from '@contract/types'
import { MAX_PREFERENCES, MAX_PROFILE_RECORDS, PRELIMINARY_BELOW } from '@contract/search/preference-constants'
import { companyCompleteness } from '@contract/search/company-info-constants'
import { useCompanies } from '@/entities/company'
import { buildPreferences, cancelPreferencesBuild } from '@/entities/preference-profile'
import { translateError, useI18n } from '@/shared/i18n'
import { AlertIcon } from '@/shared/ui'
import { useAiBusy } from '@/entities/ai-activity'

/**
 * "Build company preferences" / "Build job preferences". Runs only on click; reads stored ratings only, with
 * web access off. Without ratings, or when every rated record has only a name, it explains the next step and
 * makes no model call. So it does when the user's own preferences take every place (Stage 3.7).
 */
export function BuildPreferences(props: {
  state: PreferenceState
  otherBuilding: boolean
  /** More actions in the same toolbar (e.g. clearing the profile). */
  actions?: ReactNode
  /** Opens the list the profile is built from; shown as a link in the hint of a disabled build. */
  onOpenList?(): void
}) {
  const { t } = useI18n()
  const { kind, inputCount, onlyNameCount, building, profile } = props.state
  // Every rated record has only a name: nothing to conclude from, so the build is not offered.
  const onlyNames = inputCount > 0 && onlyNameCount >= Math.min(inputCount, MAX_PROFILE_RECORDS)
  // Stage 3.7: the user's own preferences keep their places; when they take all of them the model is not asked.
  const noRoom = props.state.items.filter((x) => x.origin === 'custom').length >= MAX_PREFERENCES
  /** Nothing to build from, or no place for it: the button is disabled and the hint says why. */
  const blocked = inputCount === 0 || onlyNames || noRoom
  const ai = useAiBusy('preferences')
  const { companies } = useCompanies()
  // Plan 7.13: companies that have some basic information (from the fill or typed in): what a rating can explain.
  const withInfo = companies.filter((c) => companyCompleteness(c) !== 'empty').length
  // Plan 7.15: counted over every saved company (the store is never filtered), updated with each rating change.
  const unrated = companies.filter((c) => c.rating === null).length
  /** Rated, but without basic information: a missing fill, told apart from missing stars. */
  const ratedNoInfo = companies.filter((c) => c.rating !== null && companyCompleteness(c) === 'empty').length
  /** Why a build is not possible, as the next step for the user. */
  const reason = noRoom
    ? t('prefs.noRoom', { max: MAX_PREFERENCES })
    : kind === 'company'
      ? withInfo === 0
        ? t('prefs.prepare.company.fill')
        : t('prefs.prepare.company.rate', { n: withInfo })
      : inputCount === 0
        ? t('prefs.noInput.job')
        : t('prefs.onlyNames.job')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  /**
   * Plan 7.15: how to prepare companies, always shown for company preferences: the four steps, why both a rating and
   * basic information are needed, and how many saved companies are not rated (they take no part in the build).
   * `available`: the build can run; the text then speaks of the other companies, never of a blocked button.
   */
  const companyPrepare = (available: boolean) => (
    <div className={`prepare-steps small${available ? ' available' : ''}`} role="note">
      <h4>{t(available ? 'prefs.prepare.moreTitle' : 'prefs.prepare.stepsTitle')}</h4>
      <ol>
        <li>
          {t('prefs.prepare.step1')}
          {props.onOpenList && (
            <>
              {' '}
              <button className="link small" onClick={props.onOpenList}>
                {t('prefs.prepare.openList')}
              </button>
            </>
          )}
        </li>
        <li>{t('prefs.prepare.step2')}</li>
        <li>{t('prefs.prepare.step3')}</li>
        <li>{t('prefs.prepare.step4')}</li>
      </ol>
      <p className="muted">{t('prefs.prepare.bothNeeded')}</p>
      <p className="prepare-count" aria-live="polite">
        {companies.length === 0 ? (
          t('prefs.unrated.noCompanies')
        ) : unrated === 0 ? (
          t('prefs.unrated.none')
        ) : (
          <>
            <b>{t('prefs.unrated.count', { n: unrated })}</b> {t('prefs.unrated.why')}
          </>
        )}
      </p>
      {ratedNoInfo > 0 && <p className="prepare-count">{t('prefs.unrated.noInfo', { n: ratedNoInfo })}</p>}
    </div>
  )

  async function build() {
    setMessage(null)
    try {
      const result = await buildPreferences(kind)
      if (result.status === 'no_input') setMessage({ ok: false, text: t(`prefs.noInput.${kind}`) })
      else if (result.status === 'insufficient') setMessage({ ok: false, text: t(`prefs.onlyNames.${kind}`) })
      else if (result.status === 'no_room') setMessage({ ok: false, text: t('prefs.noRoom', { max: MAX_PREFERENCES }) })
      else if (result.changedDuringBuild) setMessage({ ok: false, text: t('prefs.changedDuring') })
      else if (result.trimmed > 0) setMessage({ ok: false, text: t('prefs.trimmed', { n: result.trimmed }) })
      else setMessage({ ok: true, text: t('prefs.built') })
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    }
  }

  return (
    <div className="build-preferences">
      <div className="toolbar">
        <button
          className="primary"
          disabled={building || props.otherBuilding || blocked || ai.blocked}
          title={ai.reason}
          onClick={() => void build()}
        >
          {building ? t('prefs.building') : t(profile ? `prefs.rebuild.${kind}` : `prefs.build.${kind}`)}
        </button>
        {building && (
          <button className="link" onClick={() => void cancelPreferencesBuild()}>
            {t('prefs.cancel')}
          </button>
        )}
        {props.actions}
      </div>
      {blocked ? (
        <>
          {/* Says why the button is disabled: shown as an error, not as a muted hint. */}
          <p className="blocked-hint error small" role="note">
            <AlertIcon />
            <span>
              {reason}
              {!noRoom && kind !== 'company' && props.onOpenList && (
                <>
                  {' '}
                  <button className="link small" onClick={props.onOpenList}>
                    {t('prefs.prepare.openList')}
                  </button>
                </>
              )}
            </span>
          </p>
          {!noRoom && kind === 'company' && companyPrepare(false)}
        </>
      ) : (
        <>
          <small className="muted">
            {inputCount < PRELIMINARY_BELOW
              ? t('prefs.fewRecords', { n: inputCount, min: PRELIMINARY_BELOW })
              : t('prefs.offlineHint', { n: inputCount })}
            {onlyNameCount > 0 && ` ${t('prefs.someOnlyNames', { n: onlyNameCount })}`}
          </small>
          {/* Plan 7.15: the hint stays once the build is possible, as advice on the other companies. */}
          {kind === 'company' && companyPrepare(true)}
        </>
      )}
      {message && <div className={message.ok ? 'ok-box' : 'warn-box'}>{message.text}</div>}
    </div>
  )
}
