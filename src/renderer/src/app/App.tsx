import { useEffect, useState } from 'react'
import type { Language } from '@contract/types'
import { I18nProvider } from '@/shared/i18n'
import { Shell } from './Shell'

export function App() {
  const [language, setLanguage] = useState<Language | null>(null)

  useEffect(() => {
    void window.api.settings.getLanguage().then(setLanguage)
  }, [])

  useEffect(() => {
    if (language) document.documentElement.lang = language
  }, [language])

  if (!language) return null
  return (
    <I18nProvider language={language}>
      <Shell onLanguage={(l) => void window.api.settings.setLanguage(l).then(setLanguage)} />
    </I18nProvider>
  )
}
