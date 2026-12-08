import { convertApprox, isCurrency } from '@contract/search/currencies'
import { useI18n } from '@/shared/i18n'
import { retryExchangeRates, useExchangeRates } from '../model/rates'

/**
 * Plan 7.16: "Approximately ≈ … USD · ≈ … EUR per year" under a desired salary in another currency. A reference
 * only: it changes neither the saved amount nor the search. Without current rates it says so and converts nothing.
 */
export function SalaryApprox({ amount, currency, id }: { amount: number | null; currency: string; id?: string }) {
  const { t, locale } = useI18n()
  const state = useExchangeRates()
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null
  if (currency === 'USD' || currency === 'EUR' || !isCurrency(currency)) return null

  const date = state.rates ? new Date(state.rates.updatedAt).toLocaleDateString(locale) : ''
  const retry = (
    <button type="button" className="link small" onClick={() => void retryExchangeRates()}>
      {t('salaryApprox.retry')}
    </button>
  )
  let body
  if (state.status === 'loading') body = <span className="muted">{t('salaryApprox.loading')}</span>
  else if (state.status === 'unavailable')
    body = (
      <>
        <span className="muted">{t('salaryApprox.unavailable')}</span> {retry}
      </>
    )
  else if (state.status === 'stale')
    body = (
      <>
        <span className="muted">{t('salaryApprox.stale', { date })}</span> {retry}
      </>
    )
  else {
    const rates = state.rates!
    const usd = convertApprox(amount, currency, 'USD', rates)
    const eur = convertApprox(amount, currency, 'EUR', rates)
    body =
      usd === null || eur === null ? (
        <span className="muted">{t('salaryApprox.missing', { currency })}</span>
      ) : (
        <>
          <span className="salary-approx-value">
            {t('salaryApprox.value', { usd: usd.toLocaleString(locale), eur: eur.toLocaleString(locale) })}
          </span>{' '}
          <span className="salary-approx-source muted">
            {t('salaryApprox.rateOf', { date })}{' '}
            {rates.source.url ? (
              <a href={rates.source.url} target="_blank" rel="noreferrer">
                {rates.source.name}
              </a>
            ) : (
              rates.source.name
            )}
            . {t('salaryApprox.reference', { currency })}
          </span>
        </>
      )
  }
  return (
    <small className="salary-approx" id={id} aria-live="polite" data-status={state.status}>
      {body}
    </small>
  )
}
