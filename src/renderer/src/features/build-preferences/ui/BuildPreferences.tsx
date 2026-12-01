import { useState } from 'react'
import type { PreferenceState } from '@contract/types'
import { PRELIMINARY_BELOW } from '@contract/search/preference-constants'
import { buildPreferences, cancelPreferencesBuild } from '@/entities/preference-profile'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * "Build company preferences" / "Build job preferences". Runs only on click; reads stored ratings only, with
 * web access off. Without ratings it explains the next step and makes no model call.
 */
export function BuildPreferences(props: { state: PreferenceState; otherBuilding: boolean }) {
  const { t } = useI18n()
  const { kind, inputCount, building, profile } = props.state
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function build() {
    setMessage(null)
    try {
      const result = await buildPreferences(kind)
      if (result.status === 'no_input') setMessage({ ok: false, text: t(`prefs.noInput.${kind}`) })
      else if (result.changedDuringBuild) setMessage({ ok: false, text: t('prefs.changedDuring') })
      else setMessage({ ok: true, text: t('prefs.built', { version: result.profile.version }) })
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    }
  }

  return (
    <div className="build-preferences">
      <div className="toolbar">
        <button
          className="primary"
          disabled={building || props.otherBuilding || inputCount === 0}
          onClick={() => void build()}
        >
          {building ? t('prefs.building') : t(profile ? `prefs.rebuild.${kind}` : `prefs.build.${kind}`)}
        </button>
        {building && (
          <button className="link" onClick={() => void cancelPreferencesBuild()}>
            {t('prefs.cancel')}
          </button>
        )}
      </div>
      <small className="muted">
        {inputCount === 0
          ? t(`prefs.noInput.${kind}`)
          : inputCount < PRELIMINARY_BELOW
            ? t('prefs.fewRecords', { n: inputCount, min: PRELIMINARY_BELOW })
            : t('prefs.offlineHint', { n: inputCount })}
      </small>
      {message && <div className={message.ok ? 'ok-box' : 'warn-box'}>{message.text}</div>}
    </div>
  )
}
