import { parseErrorMessage } from '@contract/errors'
import type { Language } from '@contract/types'
import { en, type MessageKey } from './locales/en'
import { ru } from './locales/ru'

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, ru }

export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', ru: 'Русский' }

/** Locale for dates and money: day-month-year in both languages. */
export const LOCALES: Record<Language, string> = { en: 'en-GB', ru: 'ru-RU' }

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string

export function makeTranslate(language: Language): Translate {
  const dict = DICTIONARIES[language]
  return (key, params) =>
    (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
      params && name in params ? String(params[name]) : `{${name}}`
    )
}

/** Translates an `E:<code>|<detail>` message from the main process; other text is shown as is. */
export function translateError(t: Translate, error: unknown, locale = 'en-GB'): string {
  const raw = error instanceof Error ? error.message : String(error)
  const message = raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
  const parsed = parseErrorMessage(message)
  if (!parsed) return message
  const text = t(`errors.${parsed.code}` as MessageKey)
  if (!parsed.detail) return text
  const detail = /^\d{4}-\d{2}-\d{2}T/.test(parsed.detail)
    ? new Date(parsed.detail).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
    : parsed.detail
  return `${text} (${detail})`
}
