import { useState } from 'react'
import type { PreferenceState } from '@contract/types'
import { clearPreferences } from '@/entities/preference-profile'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'

/**
 * "Clear company preferences" / "Clear job preferences": deletes every saved version of one profile after a
 * confirmation. Ratings, notes and the other profile stay. Not offered while any profile is being built.
 */
export function ClearPreferences(props: { state: PreferenceState; anyBuilding: boolean }) {
  const { t } = useI18n()
  const { kind, versionCount } = props.state
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useModalDialog(open, { onOpen: () => setError(null), busy })

  if (versionCount === 0) return null

  async function confirm() {
    setBusy(true)
    try {
      await clearPreferences(kind)
      setOpen(false)
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className="danger-outline"
        disabled={props.anyBuilding}
        title={props.anyBuilding ? t('prefs.clearWhileBuilding') : undefined}
        onClick={() => setOpen(true)}
      >
        {t(`prefs.clear.${kind}`)}
      </button>
      <dialog ref={ref} className="settings confirm-dialog" onClose={ownClose(() => setOpen(false))}>
        <h3>{t(`prefs.clear.${kind}`)}?</h3>
        <p>{t('prefs.clearWhat')}</p>
        <p className="muted small">{t(`prefs.clearKeeps.${kind}`)}</p>
        <p className="small">{t('prefs.clearIrreversible')}</p>
        {error && <div className="error-box">{error}</div>}
        <div className="toolbar end">
          <button autoFocus onClick={() => setOpen(false)}>
            {t('prefs.cancel')}
          </button>
          <button className="danger" disabled={busy} onClick={() => void confirm()}>
            {t('prefs.clearConfirm')}
          </button>
        </div>
      </dialog>
    </>
  )
}
