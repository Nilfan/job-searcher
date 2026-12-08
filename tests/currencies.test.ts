import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { ExchangeRatesService, parseRatesAnswer, type FetchLike } from '../src/main/exchange-rates'
import {
  CURRENCIES,
  CURRENCY_INFO,
  convertApprox,
  currencyLabel,
  ratesStatus,
  roundApprox,
  type ExchangeRates
} from '../src/shared/search/currencies'
import { compareSalary } from '../src/shared/search/salary-constants'

// Plan 7.16: one currency list, approximate USD/EUR hint, cached rates.

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-currencies-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const DAY = 24 * 60 * 60 * 1000

describe('currency list', () => {
  it('has 20–30 unique ISO codes with the required ones and the earlier ones', () => {
    expect(CURRENCIES.length).toBeGreaterThanOrEqual(20)
    expect(CURRENCIES.length).toBeLessThanOrEqual(30)
    expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length)
    for (const c of ['USD', 'EUR', 'RUB', 'BYN', 'JPY', 'KRW', 'THB']) expect(CURRENCIES).toContain(c)
    // Values saved before plan 7.16 stay valid.
    for (const c of ['EUR', 'USD', 'GBP', 'CHF', 'PLN', 'SEK', 'AMD']) expect(CURRENCIES).toContain(c)
    for (const c of CURRENCY_INFO) {
      expect(c.code).toMatch(/^[A-Z]{3}$/)
      expect(c.en.length).toBeGreaterThan(2)
      expect(c.ru).toMatch(/[А-Яа-яЁё]/)
      // Every code is a currency the runtime can format.
      expect(() => new Intl.NumberFormat('en', { style: 'currency', currency: c.code }).format(1)).not.toThrow()
    }
  })

  it('labels options with the code and the full name', () => {
    expect(currencyLabel('USD', 'en')).toBe('USD — US Dollar')
    expect(currencyLabel('EUR', 'ru')).toBe('EUR — Евро')
    expect(currencyLabel('THB', 'en')).toBe('THB — Thai Baht')
    expect(currencyLabel('THB', 'ru')).toBe('THB — Тайский бат')
    expect(currencyLabel('XYZ', 'en')).toBe('XYZ')
  })
})

describe('approximate conversion', () => {
  const rates: ExchangeRates = {
    rates: { USD: 1, EUR: 0.92, RUB: 83.17, THB: 33.86, JPY: 150 },
    updatedAt: '2026-12-08T00:00:00.000Z',
    fetchedAt: '2026-12-08T01:00:00.000Z',
    source: { name: 'test', url: '' }
  }

  it('converts through one table and rounds to three significant digits', () => {
    expect(convertApprox(5_000_000, 'RUB', 'USD', rates)).toBe(60_100)
    expect(convertApprox(5_000_000, 'RUB', 'EUR', rates)).toBe(55_300)
    expect(convertApprox(3_000_000, 'THB', 'EUR', rates)).toBe(81_500)
    expect(convertApprox(1, 'USD', 'USD', rates)).toBe(1)
    expect(roundApprox(1_234_567)).toBe(1_230_000)
    expect(roundApprox(98)).toBe(98)
  })

  it('gives nothing for an empty amount or a missing rate', () => {
    expect(convertApprox(0, 'RUB', 'USD', rates)).toBeNull()
    expect(convertApprox(Number.NaN, 'RUB', 'USD', rates)).toBeNull()
    expect(convertApprox(100, 'BYN', 'USD', rates)).toBeNull()
  })

  it('treats rates older than three days as stale', () => {
    expect(ratesStatus(null, new Date())).toBe('unavailable')
    expect(ratesStatus(rates, new Date(Date.parse(rates.updatedAt) + 2 * DAY))).toBe('ok')
    expect(ratesStatus(rates, new Date(Date.parse(rates.updatedAt) + 4 * DAY))).toBe('stale')
  })

  it('does not change the salary comparison: another currency stays uncertain', () => {
    const fact = { component: 'base', min: 50_000, max: 60_000, currency: 'USD', period: 'year', kind: 'posting' }
    const c = compareSalary([fact] as never, { minSalary: 5_000_000, currency: 'RUB' })
    expect(c.verdict).toBe('uncertain')
    expect(c.mismatch).toBe('currency')
  })
})

describe('ExchangeRatesService', () => {
  const answer = (updated: Date, extra: Record<string, unknown> = {}) => ({
    result: 'success',
    base_code: 'USD',
    time_last_update_unix: Math.floor(updated.getTime() / 1000),
    time_next_update_unix: Math.floor((updated.getTime() + DAY) / 1000),
    rates: Object.fromEntries(CURRENCIES.map((c) => [c, c === 'USD' ? 1 : 2])),
    ...extra
  })
  const counting = (body: () => unknown) => {
    const calls = { n: 0 }
    const fetch: FetchLike = async () => {
      calls.n++
      return { ok: true, json: async () => body() }
    }
    return { calls, fetch }
  }

  it('reads only a successful USD table', () => {
    const now = new Date('2026-12-08T10:00:00Z')
    expect(parseRatesAnswer(answer(now), now)?.rates.RUB).toBe(2)
    expect(parseRatesAnswer({ ...answer(now), result: 'error' }, now)).toBeNull()
    expect(parseRatesAnswer({ ...answer(now), base_code: 'EUR' }, now)).toBeNull()
    expect(parseRatesAnswer(null, now)).toBeNull()
  })

  it('caches the answer until the next update, in memory and in the file', async () => {
    let now = new Date('2026-12-08T10:00:00Z')
    const { calls, fetch } = counting(() => answer(new Date('2026-12-08T00:00:00Z')))
    const file = join(dir, 'rates.json')
    const service = new ExchangeRatesService(file, { fetch, now: () => now })
    expect((await service.get()).status).toBe('ok')
    await service.get()
    await service.get()
    expect(calls.n).toBe(1)

    // A new start reads the file and does not ask again before the next update.
    const again = new ExchangeRatesService(file, { fetch, now: () => now })
    expect((await again.get()).rates?.rates.RUB).toBe(2)
    expect(calls.n).toBe(1)

    now = new Date('2026-12-09T01:00:00Z')
    await again.get()
    expect(calls.n).toBe(2)
  })

  it('says unavailable without a cache and keeps cached rates on failure', async () => {
    const now = new Date('2026-12-08T10:00:00Z')
    const offline: FetchLike = async () => {
      throw new Error('offline')
    }
    const none = await new ExchangeRatesService(join(dir, 'none.json'), { fetch: offline, now: () => now }).get()
    expect(none).toEqual({ status: 'unavailable', rates: null, failed: true })

    const file = join(dir, 'rates.json')
    writeFileSync(
      file,
      JSON.stringify({
        ...parseRatesAnswer(answer(new Date('2026-12-07T00:00:00Z')), now),
        nextUpdateAt: '2026-12-08T00:00:00Z'
      })
    )
    const cached = await new ExchangeRatesService(file, { fetch: offline, now: () => now }).get()
    expect(cached.status).toBe('ok')
    expect(cached.failed).toBe(true)
  })

  it('marks old rates stale instead of using them as current', async () => {
    const now = new Date('2026-12-20T10:00:00Z')
    const offline: FetchLike = async () => ({ ok: false, json: async () => ({}) })
    const file = join(dir, 'rates.json')
    writeFileSync(file, JSON.stringify(parseRatesAnswer(answer(new Date('2026-12-08T00:00:00Z')), now)))
    const state = await new ExchangeRatesService(file, { fetch: offline, now: () => now }).get()
    expect(state.status).toBe('stale')
    expect(state.rates?.updatedAt).toBe('2026-12-08T00:00:00.000Z')
  })

  it('does not retry on its own right after a failure, but a forced retry goes out', async () => {
    let now = new Date('2026-12-08T10:00:00Z')
    let fail = true
    const calls = { n: 0 }
    const fetch: FetchLike = async () => {
      calls.n++
      if (fail) throw new Error('offline')
      return { ok: true, json: async () => answer(new Date('2026-12-08T00:00:00Z')) }
    }
    const service = new ExchangeRatesService(join(dir, 'rates.json'), { fetch, now: () => now })
    await service.get()
    await service.get()
    expect(calls.n).toBe(1)
    fail = false
    now = new Date(now.getTime() + 20_000)
    expect((await service.get(true)).status).toBe('ok')
    expect(calls.n).toBe(2)
    expect(JSON.parse(readFileSync(join(dir, 'rates.json'), 'utf8')).rates.THB).toBe(2)
  })
})

describe('stored currency', () => {
  it('keeps a code outside the list instead of replacing it, and refuses to save it', () => {
    const file = join(dir, 'app.db')
    new AppDb(file).close()
    const raw = new DatabaseSync(file)
    raw.prepare(`UPDATE profile SET currency = 'XYZ' WHERE id = 1`).run()
    raw.close()
    const db = new AppDb(file)
    const p = db.getProfile().preferences
    expect(p.currency).toBe('XYZ')
    expect(() => db.savePreferences(p)).toThrow()
    db.savePreferences({ ...p, currency: 'THB', minSalary: 3_000_000 })
    expect(db.getProfile().preferences).toMatchObject({ currency: 'THB', minSalary: 3_000_000 })
    db.close()
  })
})
