/**
 * Plan 7.16: the one currency reference of the app (forms, validation, storage, launch). Codes are ISO 4217; names
 * are written out here, not taken from `Intl.DisplayNames`, so every option reads the same on every runtime.
 * Salary amounts of jobs keep whatever ISO code their source states: this list limits only the user's own choice.
 */

export const CURRENCY_INFO = [
  { code: 'USD', en: 'US Dollar', ru: 'Доллар США' },
  { code: 'EUR', en: 'Euro', ru: 'Евро' },
  { code: 'GBP', en: 'British Pound', ru: 'Британский фунт' },
  { code: 'CHF', en: 'Swiss Franc', ru: 'Швейцарский франк' },
  { code: 'RUB', en: 'Russian Ruble', ru: 'Российский рубль' },
  { code: 'BYN', en: 'Belarusian Ruble', ru: 'Белорусский рубль' },
  { code: 'KZT', en: 'Kazakhstani Tenge', ru: 'Казахстанский тенге' },
  { code: 'AMD', en: 'Armenian Dram', ru: 'Армянский драм' },
  { code: 'GEL', en: 'Georgian Lari', ru: 'Грузинский лари' },
  { code: 'TRY', en: 'Turkish Lira', ru: 'Турецкая лира' },
  { code: 'PLN', en: 'Polish Zloty', ru: 'Польский злотый' },
  { code: 'CZK', en: 'Czech Koruna', ru: 'Чешская крона' },
  { code: 'SEK', en: 'Swedish Krona', ru: 'Шведская крона' },
  { code: 'NOK', en: 'Norwegian Krone', ru: 'Норвежская крона' },
  { code: 'DKK', en: 'Danish Krone', ru: 'Датская крона' },
  { code: 'ILS', en: 'Israeli New Shekel', ru: 'Израильский шекель' },
  { code: 'AED', en: 'UAE Dirham', ru: 'Дирхам ОАЭ' },
  { code: 'SAR', en: 'Saudi Riyal', ru: 'Саудовский риял' },
  { code: 'INR', en: 'Indian Rupee', ru: 'Индийская рупия' },
  { code: 'CNY', en: 'Chinese Yuan', ru: 'Китайский юань' },
  { code: 'HKD', en: 'Hong Kong Dollar', ru: 'Гонконгский доллар' },
  { code: 'SGD', en: 'Singapore Dollar', ru: 'Сингапурский доллар' },
  { code: 'JPY', en: 'Japanese Yen', ru: 'Японская иена' },
  { code: 'KRW', en: 'South Korean Won', ru: 'Южнокорейская вона' },
  { code: 'THB', en: 'Thai Baht', ru: 'Тайский бат' },
  { code: 'AUD', en: 'Australian Dollar', ru: 'Австралийский доллар' },
  { code: 'NZD', en: 'New Zealand Dollar', ru: 'Новозеландский доллар' },
  { code: 'CAD', en: 'Canadian Dollar', ru: 'Канадский доллар' },
  { code: 'BRL', en: 'Brazilian Real', ru: 'Бразильский реал' },
  { code: 'MXN', en: 'Mexican Peso', ru: 'Мексиканское песо' }
] as const

export type Currency = (typeof CURRENCY_INFO)[number]['code']
export const CURRENCIES: readonly Currency[] = CURRENCY_INFO.map((c) => c.code)

export function isCurrency(v: unknown): v is Currency {
  return typeof v === 'string' && (CURRENCIES as readonly string[]).includes(v)
}

/** "USD — US Dollar" / "USD — Доллар США"; an unknown code is shown as is. */
export function currencyLabel(code: string, language: 'en' | 'ru'): string {
  const info = CURRENCY_INFO.find((c) => c.code === code)
  return info ? `${info.code} — ${info[language]}` : code
}

// ---- approximate conversion (plan 7.16: a reference hint only, never a search rule) ----

/** Rates against USD (1 USD = rates[code] units), as one source published them at one time. */
export interface ExchangeRates {
  rates: Partial<Record<Currency, number>>
  /** When the source last updated the rates (ISO). */
  updatedAt: string
  /** When this app received them (ISO). */
  fetchedAt: string
  source: { name: string; url: string }
}

/**
 * - ok: rates are current (published within RATES_STALE_AFTER_MS);
 * - stale: the newest rates the app has are older than that: nothing is converted with them;
 * - unavailable: no rates at all (no network, source error);
 * - loading: the first request has not answered yet.
 */
export type RatesStatus = 'loading' | 'ok' | 'stale' | 'unavailable'

export interface RatesState {
  status: RatesStatus
  /** The newest rates the app has; kept on `stale` to show their date, never used for conversion then. */
  rates: ExchangeRates | null
  /** True when the last request failed (the state may still be `ok` from the cache). */
  failed: boolean
}

/** Rates older than this are not used for the hint (the source updates once a day). */
export const RATES_STALE_AFTER_MS = 3 * 24 * 60 * 60 * 1000

export function ratesStatus(rates: ExchangeRates | null, now: Date): Exclude<RatesStatus, 'loading'> {
  if (!rates) return 'unavailable'
  return now.getTime() - new Date(rates.updatedAt).getTime() > RATES_STALE_AFTER_MS ? 'stale' : 'ok'
}

/** Keeps three significant digits: 1 234 567 → 1 230 000, 9 876 → 9 880. */
export function roundApprox(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  const step = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 2)
  return Math.round(value / step) * step
}

/** `amount` in `from` converted to `to` with one set of rates and rounded; null when a rate is missing. */
export function convertApprox(amount: number, from: string, to: string, rates: ExchangeRates): number | null {
  const r = rates.rates as Record<string, number | undefined>
  const a = from === 'USD' ? 1 : r[from]
  const b = to === 'USD' ? 1 : r[to]
  if (!a || !b || !Number.isFinite(amount) || amount <= 0) return null
  return roundApprox((amount / a) * b)
}
