import type { Language } from '@contract/types'
import { LanguageSelect } from '@/features/change-language'
import { ThemeSwitch } from '@/features/change-theme'
import { DataSection } from '@/features/clear-data'
import { useI18n } from '@/shared/i18n'
import { useModalDialog } from '@/shared/ui'

/** App options: interface language, theme, and clearing data (Stage 3.9). */
export function SettingsDialog(props: { open: boolean; onClose(): void; onLanguage(language: Language): void }) {
  const { t } = useI18n()
  const ref = useModalDialog(props.open)

  return (
    <dialog ref={ref} className="settings" onClose={props.onClose} onCancel={props.onClose}>
      <h3>{t('settings.title')}</h3>
      <LanguageSelect onLanguage={props.onLanguage} />
      <ThemeSwitch />
      <DataSection />
      <div className="toolbar end">
        <button onClick={props.onClose}>{t('settings.close')}</button>
      </div>
    </dialog>
  )
}
