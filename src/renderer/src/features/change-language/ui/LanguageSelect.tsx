import { LANGUAGES, type Language } from '@contract/types'
import { LANGUAGE_NAMES, useI18n } from '@/shared/i18n'

/** Interface language; the app root owns the value and saves it. */
export function LanguageSelect(props: { onLanguage(language: Language): void }) {
  const { t, language } = useI18n()
  return (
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
  )
}
