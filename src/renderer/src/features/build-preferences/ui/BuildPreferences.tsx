import { useState, type ReactNode } from 'react'
import type { PreferenceState } from '@contract/types'
import { MAX_PROFILE_RECORDS, PRELIMINARY_BELOW } from '@contract/search/preference-constants'
import { buildPreferences, cancelPreferencesBuild } from '@/entities/preference-profile'
import { translateError, useI18n } from '@/shared/i18n'
import { AlertIcon } from '@/shared/ui'
import { useAiBusy } from '@/entities/ai-activity'

/**
 * "Build company preferences" / "Build job preferences". Runs only on click; reads stored ratings only, with
 * web access off. Without ratings, or when every rated record has only a name, it explains the next step and
 * makes no model call.
 */
export function BuildPreferences(props: {
  state: PreferenceState
  otherBuilding: boolean
  /** More actions in the same toolbar (e.g. clearing the profile). */
  actions?: ReactNode
}) {
  const { t } = useI18n()
  const { kind, inputCount, onlyNameCount, building, profile } = props.state
  // Every rated record has only a name: nothing to conclude from, so the build is not offered.
  const onlyNames = inputCount > 0 && onlyNameCount >= Math.min(inputCount, MAX_PROFILE_RECORDS)
  /** Nothing to build from: the button is disabled and the hint says why. */
  const blocked = inputCount === 0 || onlyNames
  const ai = useAiBusy('preferences')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function build() {
    setMessage(null)
    try {
      const result = await buildPreferences(kind)
      if (result.status === 'no_input') setMessage({ ok: false, text: t(`prefs.noInput.${kind}`) })
      else if (result.status === 'insufficient') setMessage({ ok: false, text: t(`prefs.onlyNames.${kind}`) })
      else if (result.changedDuringBuild) setMessage({ ok: false, text: t('prefs.changedDuring') })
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
        // Says why the button is disabled: shown as an error, not as a muted hint.
        <p className="blocked-hint error small" role="note">
          <AlertIcon />
          <span>{inputCount === 0 ? t(`prefs.noInput.${kind}`) : t(`prefs.onlyNames.${kind}`)}</span>
        </p>
      ) : (
        <small className="muted">
          {inputCount < PRELIMINARY_BELOW
            ? t('prefs.fewRecords', { n: inputCount, min: PRELIMINARY_BELOW })
            : t('prefs.offlineHint', { n: inputCount })}
          {onlyNameCount > 0 && ` ${t('prefs.someOnlyNames', { n: onlyNameCount })}`}
        </small>
      )}
      {message && <div className={message.ok ? 'ok-box' : 'warn-box'}>{message.text}</div>}
    </div>
  )
}
