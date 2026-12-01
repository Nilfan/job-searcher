import { useEffect, useState } from 'react'
import { THEMES, type Theme } from '@contract/types'
import { useI18n } from '@/shared/i18n'

/** System / Light / Dark. The main process applies it to the whole window at once. */
export function ThemeSwitch() {
  const { t } = useI18n()
  const [theme, setTheme] = useState<Theme | null>(null)

  useEffect(() => {
    void window.api.settings.getTheme().then(setTheme)
  }, [])

  return (
    <div className="field">
      <span>{t('settings.theme')}</span>
      <div className="segmented" role="radiogroup" aria-label={t('settings.theme')}>
        {THEMES.map((th) => (
          <button
            key={th}
            role="radio"
            aria-checked={theme === th}
            className={theme === th ? 'active' : ''}
            onClick={() => void window.api.settings.setTheme(th).then(setTheme)}
          >
            {t(`theme.${th}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
