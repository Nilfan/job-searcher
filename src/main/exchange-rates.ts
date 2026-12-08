import { readFileSync, writeFileSync } from 'node:fs'
import {
  CURRENCIES,
  ratesStatus,
  type Currency,
  type ExchangeRates,
  type RatesState
} from '../shared/search/currencies'

/**
 * Plan 7.16: exchange rates for the approximate USD/EUR hint under the desired salary.
 *
 * Source: ExchangeRate-API "Open Access" (https://open.er-api.com/v6/latest/USD): free, no key, updated once a day,
 * covers all 30 currencies of the app including RUB, BYN, KZT, AMD, GEL and THB (checked 2026-12-08). Its terms ask
 * for attribution and for no more than about one request per update, so the answer is cached in a file and asked
 * again only after the source's next update time. Only a fixed URL is requested: no user data leaves the app.
 * The rates are a reference for the hint only; salary comparison and search rules never use them.
 */

export const RATES_URL = 'https://open.er-api.com/v6/latest/USD'
const SOURCE = { name: 'ExchangeRate-API', url: 'https://www.exchangerate-api.com' }
/** Without a stated next update, ask again after this long. */
const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000
/** After a failed request, wait this long before asking again on its own (a forced retry may come sooner). */
const RETRY_AFTER_MS = 10 * 60 * 1000
/** A forced retry is not sent more often than this. */
const FORCE_MIN_GAP_MS = 15 * 1000
const TIMEOUT_MS = 10_000

interface Cached extends ExchangeRates {
  /** When the source plans its next update (ISO), or null. */
  nextUpdateAt: string | null
}

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal }
) => Promise<{ ok: boolean; json(): Promise<unknown> }>

/** Reads the source's answer; null when it is not a successful USD table with every currency of the app. */
export function parseRatesAnswer(body: unknown, now: Date, source = SOURCE): Cached | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.result !== 'success' || b.base_code !== 'USD') return null
  const raw = b.rates as Record<string, unknown> | undefined
  const updated = Number(b.time_last_update_unix)
  if (!raw || !Number.isFinite(updated) || updated <= 0) return null
  const rates: Partial<Record<Currency, number>> = {}
  for (const code of CURRENCIES) {
    const v = raw[code]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) rates[code] = v
  }
  if (rates.USD !== 1 || !rates.EUR) return null
  const next = Number(b.time_next_update_unix)
  return {
    rates,
    updatedAt: new Date(updated * 1000).toISOString(),
    fetchedAt: now.toISOString(),
    nextUpdateAt: Number.isFinite(next) && next > 0 ? new Date(next * 1000).toISOString() : null,
    source
  }
}

export class ExchangeRatesService {
  private cached: Cached | null
  private lastAttempt = 0
  private lastFailed = false
  private inflight: Promise<RatesState> | null = null

  private readonly fetchFn: FetchLike
  private readonly now: () => Date
  private readonly source: ExchangeRates['source']

  constructor(
    private readonly file: string,
    options: { fetch?: FetchLike; now?: () => Date; source?: ExchangeRates['source'] } = {}
  ) {
    this.fetchFn = options.fetch ?? ((url, init) => fetch(url, init))
    this.now = options.now ?? (() => new Date())
    this.source = options.source ?? SOURCE
    this.cached = this.readCache()
  }

  /** The rates to use now; asks the source only when the cache is due (or on `force`, at most every 15 s). */
  get(force = false): Promise<RatesState> {
    if (this.inflight) return this.inflight
    const now = this.now().getTime()
    const due =
      !this.cached ||
      now >=
        (this.cached.nextUpdateAt
          ? Date.parse(this.cached.nextUpdateAt)
          : Date.parse(this.cached.fetchedAt) + REFRESH_AFTER_MS)
    const waited = now - this.lastAttempt >= (force ? FORCE_MIN_GAP_MS : this.lastFailed ? RETRY_AFTER_MS : 0)
    if (!(due || force) || !waited) return Promise.resolve(this.state())
    this.inflight = this.refresh().finally(() => (this.inflight = null))
    return this.inflight
  }

  private async refresh(): Promise<RatesState> {
    this.lastAttempt = this.now().getTime()
    try {
      const res = await this.fetchFn(RATES_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      const parsed = res.ok ? parseRatesAnswer(await res.json(), this.now(), this.source) : null
      if (!parsed) throw new Error('bad answer')
      // Never replace newer rates with older ones.
      if (!this.cached || parsed.updatedAt >= this.cached.updatedAt) this.cached = parsed
      this.writeCache()
      this.lastFailed = false
    } catch {
      this.lastFailed = true
    }
    return this.state()
  }

  private state(): RatesState {
    const rates = this.cached ? { ...this.cached } : null
    if (rates) delete (rates as Partial<Cached>).nextUpdateAt
    return { status: ratesStatus(rates, this.now()), rates, failed: this.lastFailed }
  }

  private readCache(): Cached | null {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Cached
      if (!raw || typeof raw.updatedAt !== 'string' || typeof raw.fetchedAt !== 'string' || !raw.rates) return null
      if (Number.isNaN(Date.parse(raw.updatedAt)) || Number.isNaN(Date.parse(raw.fetchedAt))) return null
      return { ...raw, source: this.source, nextUpdateAt: raw.nextUpdateAt ?? null }
    } catch {
      return null
    }
  }

  private writeCache(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.cached, null, 2))
    } catch {
      // The cache is a convenience: without it the rates are simply asked again next time.
    }
  }
}

/**
 * Demo mode: no network. JOB_SEARCHER_DEMO_RATES = "offline" (no answer), "stale" (an old table) or anything else
 * (a fixed table dated now). The source is named "Demo rates (not real)" so they are never taken for real ones.
 */
export function demoRatesFetch(mode: string | undefined): FetchLike {
  return async () => {
    if (mode === 'offline') throw new Error('offline')
    const updated = mode === 'stale' ? Date.now() - 10 * 24 * 60 * 60 * 1000 : Date.now()
    return {
      ok: true,
      json: async () => ({
        result: 'success',
        base_code: 'USD',
        time_last_update_unix: Math.floor(updated / 1000),
        time_next_update_unix: Math.floor(Date.now() / 1000) + 24 * 3600,
        rates: DEMO_RATES
      })
    }
  }
}

export const DEMO_SOURCE = { name: 'Demo rates (not real)', url: '' }

const DEMO_RATES: Record<Currency, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CHF: 0.88,
  RUB: 83,
  BYN: 3.03,
  KZT: 505,
  AMD: 390,
  GEL: 2.7,
  TRY: 34,
  PLN: 3.95,
  CZK: 23,
  SEK: 10.5,
  NOK: 10.8,
  DKK: 6.9,
  ILS: 3.7,
  AED: 3.6725,
  SAR: 3.75,
  INR: 84,
  CNY: 7.2,
  HKD: 7.8,
  SGD: 1.34,
  JPY: 150,
  KRW: 1380,
  THB: 33.9,
  AUD: 1.52,
  NZD: 1.67,
  CAD: 1.37,
  BRL: 5.6,
  MXN: 19.5
}
