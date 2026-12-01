import { useEffect, useRef } from 'react'
import { LANGUAGES, type Language } from '../../../shared/types'
import { LANGUAGE_NAMES, useI18n } from '../i18n'

/** App options. For now: interface language only. */
export function SettingsDialog(props: { open: boolean; onClose(): void; onLanguage(language: Language): void }) {
  const { t, language } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (props.open && !dialog.open) dialog.showModal()
    if (!props.open && dialog.open) dialog.close()
  }, [props.open])

  return (
    <dialog ref={ref} className="settings" onClose={props.onClose} onCancel={props.onClose}>
      <h3>{t('settings.title')}</h3>
      <label className="field">
        <span>{t('settings.language')}</span>
        <select value={language} onChange={(e) => props.onLanguage(e.target.value as Language)}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_NAMES[l]}
            </option>
          ))}
        </select>
      </label>
      <div className="toolbar end">
        <button onClick={props.onClose}>{t('settings.close')}</button>
      </div>
    </dialog>
  )
}
