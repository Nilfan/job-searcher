import { JobVerifyAnswer } from '../../shared/search/verify'

export type JobVerifyOutcome = { ok: true; answer: JobVerifyAnswer } | { ok: false; errors: string[] }

/**
 * Parses and checks a verification answer: JSON, the strict schema, and one country fit per candidate country
 * in the candidate's order (the app shows them per country).
 */
export function parseJobVerifyOutput(raw: string, countries: readonly string[]): JobVerifyOutcome {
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
  const parsed = JobVerifyAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }
  const got = parsed.data.finding.countryFits.map((c) => c.country)
  if (got.length !== countries.length || got.some((c, i) => c.toLowerCase() !== countries[i].toLowerCase()))
    return {
      ok: false,
      errors: [`finding.countryFits: give exactly one entry per country, in this order: ${countries.join(', ')}`]
    }
  return { ok: true, answer: parsed.data }
}
