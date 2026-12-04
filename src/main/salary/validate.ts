import { countryCode } from '../../shared/search/countries'
import { SalaryResearchAnswer } from '../../shared/search/salary'

export type SalaryOutcomeParse = { ok: true; answer: SalaryResearchAnswer } | { ok: false; errors: string[] }

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

const clean = (s: string | null, max = 400) => {
  const t = s?.trim().replace(/\s+/g, ' ') ?? ''
  return t ? t.slice(0, max) : null
}

/**
 * Parses and checks a salary answer:
 * - JSON and the strict schema;
 * - "found" has amounts, "insufficient" has none;
 * - every amount has an http(s) source and a quote, at least one positive number, min ≤ max, an ISO currency;
 * - the country is one of `countries` (ISO codes the job applies to): an amount of another country is refused;
 * - a comparable role names what it is compared with, regional data names its sample.
 * Returns a normalized answer (trimmed text, country as a code, currency upper case), or errors for one repair.
 */
export function parseSalaryOutput(raw: string, countries: readonly string[]): SalaryOutcomeParse {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const parsed = SalaryResearchAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }
  const a = parsed.data
  const errors: string[] = []
  if (a.outcome === 'found' && a.amounts.length === 0) errors.push('amounts: "found" needs at least one amount')
  if (a.outcome === 'insufficient' && a.amounts.length > 0)
    errors.push('amounts: "insufficient" has no amounts; use "found" or drop them')

  const allowed = new Set(countries)
  const amounts = a.amounts.map((x, i) => {
    const at = `amounts.${i}`
    if (!isHttpUrl(x.sourceUrl)) errors.push(`${at}.sourceUrl: not an http(s) URL`)
    if (!x.quote.trim()) errors.push(`${at}.quote: quote the words that state the amount`)
    const numbers = [x.min, x.max].filter((n): n is number => n !== null)
    if (numbers.length === 0) errors.push(`${at}: give min or max as found in the source`)
    if (numbers.some((n) => !Number.isFinite(n) || n <= 0)) errors.push(`${at}: amounts must be positive numbers`)
    if (x.min !== null && x.max !== null && x.min > x.max) errors.push(`${at}: min is greater than max`)
    const currency = x.currency.trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(currency)) errors.push(`${at}.currency: use an ISO 4217 code such as EUR`)
    const code = countryCode(x.country)
    if (!code) errors.push(`${at}.country: "${x.country}" is not a known country`)
    else if (allowed.size > 0 && !allowed.has(code))
      errors.push(
        `${at}.country: ${x.country} is not a country of this job; amounts of another country are not comparable`
      )
    if (x.basis === 'comparable_role' && !clean(x.comparison))
      errors.push(`${at}.comparison: name the company, role, level and region compared with`)
    if (x.basis === 'regional' && !clean(x.sample))
      errors.push(`${at}.sample: name the role, region, date and kind of sample of the statistics`)
    return {
      ...x,
      currency,
      country: code ?? x.country,
      level: clean(x.level, 80),
      comparison: x.basis === 'posting' ? null : clean(x.comparison),
      sample: x.basis === 'posting' ? null : clean(x.sample),
      differences: x.basis === 'posting' ? null : clean(x.differences),
      publishedAt: clean(x.publishedAt, 40),
      quote: x.quote.trim().slice(0, 400)
    }
  })
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) }
  return {
    ok: true,
    answer: {
      outcome: a.outcome,
      amounts,
      explanation: clean(a.explanation, 800) ?? '',
      unknowns: a.unknowns.map((u) => u.trim()).filter(Boolean)
    }
  }
}
