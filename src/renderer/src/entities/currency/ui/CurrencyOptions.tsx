import { CURRENCY_INFO, currencyLabel, isCurrency } from '@contract/search/currencies'
import { useI18n } from '@/shared/i18n'

/**
 * Plan 7.16: the options of every currency select, as "USD — US Dollar" / "USD — Доллар США". A stored code
 * outside the list stays selected and is marked unsupported instead of being replaced silently. Sorted by code, so
 * typing letters in the open list finds a currency quickly.
 */
const BY_CODE = [...CURRENCY_INFO].sort((a, b) => a.code.localeCompare(b.code))

export function CurrencyOptions({ value }: { value: string }) {
  const { t, language } = useI18n()
  return (
    <>
      {!isCurrency(value) && <option value={value}>{t('currency.unsupported', { code: value })}</option>}
      {BY_CODE.map((c) => (
        <option key={c.code} value={c.code}>
          {currencyLabel(c.code, language)}
        </option>
      ))}
    </>
  )
}
