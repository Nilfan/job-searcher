import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Language } from '@contract/types'
import { LOCALES, makeTranslate, type Translate } from './translate'

interface I18n {
  language: Language
  locale: string
  t: Translate
}

const I18nContext = createContext<I18n>({ language: 'en', locale: LOCALES.en, t: makeTranslate('en') })

export function I18nProvider(props: { language: Language; children: ReactNode }) {
  // Stable per language, so effects that depend on `t` do not re-run on every render.
  const value = useMemo<I18n>(
    () => ({ language: props.language, locale: LOCALES[props.language], t: makeTranslate(props.language) }),
    [props.language]
  )
  return <I18nContext.Provider value={value}>{props.children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  return useContext(I18nContext)
}
