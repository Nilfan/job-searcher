import {
  COMPANY_SECTIONS,
  CompanyPreferenceAnswer,
  JOB_SECTIONS,
  JobPreferenceAnswer,
  type Insight
} from '../../shared/search/preferences'
import type { ProfileKind } from '../../shared/search/feedback'

export type PreferenceOutcome<T> = { ok: true; answer: T } | { ok: false; errors: string[] }

const RANK = { low: 0, medium: 1, high: 2 } as const
const BY_RANK = ['low', 'medium', 'high'] as const

/**
 * The app's own limit on confidence, whatever the model said: one supporting record → at most "low",
 * two → at most "medium". A single rating never becomes a firm rule.
 */
export function capConfidence(insight: Insight): Insight {
  const n = new Set(insight.supportingIds).size
  const cap = n <= 1 ? 0 : n === 2 ? 1 : 2
  return { ...insight, confidence: BY_RANK[Math.min(RANK[insight.confidence], cap)] }
}

/**
 * Parses and checks a profile answer: JSON, strict schema, and every cited id must be one of the records sent.
 * Returns the answer with confidence capped, or readable errors for one repair request.
 */
export function parsePreferenceOutput(
  kind: ProfileKind,
  raw: string,
  inputIds: ReadonlySet<number>
): PreferenceOutcome<CompanyPreferenceAnswer | JobPreferenceAnswer> {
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
  const parsed = (kind === 'company' ? CompanyPreferenceAnswer : JobPreferenceAnswer).safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }

  const answer = parsed.data as Record<string, unknown>
  const sections: readonly string[] = kind === 'company' ? COMPANY_SECTIONS : JOB_SECTIONS
  const errors: string[] = []
  for (const section of sections) {
    ;(answer[section] as Insight[]).forEach((insight, i) => {
      if (insight.supportingIds.length === 0) errors.push(`${section}.${i}.supportingIds: cite at least one record`)
      for (const id of insight.supportingIds)
        if (!inputIds.has(id)) errors.push(`${section}.${i}.supportingIds: ${id} is not one of the records`)
    })
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) }

  const capped = { ...answer }
  for (const section of sections) capped[section] = (answer[section] as Insight[]).map(capConfidence)
  return { ok: true, answer: capped as CompanyPreferenceAnswer | JobPreferenceAnswer }
}
