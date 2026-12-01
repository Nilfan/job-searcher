import {
  MAX_PREFERENCES,
  CompanyPreferenceCards,
  JobPreferenceCards,
  NEGATIVE_UP_TO,
  POSITIVE_FROM,
  preferenceTitleKey,
  type CompanyInput,
  type JobInput,
  type Preference,
  type PreferenceCards
} from '../../shared/search/preferences'
import type { ProfileKind } from '../../shared/search/feedback'

export type PreferenceOutcome<T> = { ok: true; answer: T } | { ok: false; errors: string[] }

const RANK = { low: 0, medium: 1, high: 2 } as const
const BY_RANK = ['low', 'medium', 'high'] as const

/**
 * The app's own limits, whatever the model said: one supporting record → at most "low" confidence and always
 * tentative; two → at most "medium". A single rating never becomes a firm rule.
 */
export function capConfidence<T extends Pick<Preference, 'supportingIds' | 'confidence'>>(item: T): T {
  const n = new Set(item.supportingIds).size
  const cap = n <= 1 ? 0 : n === 2 ? 1 : 2
  return { ...item, confidence: BY_RANK[Math.min(RANK[item.confidence], cap)] }
}

/**
 * Parses and checks a profile answer:
 * - JSON and the strict schema (at most MAX_PREFERENCES cards);
 * - every card cites at least one record, only records that were sent, and none that has only a name;
 * - a record supports a direction only if its rating points that way or it has a note saying why;
 * - counter-examples are records that were sent and are not also supporting;
 * - no two cards with the same title;
 * - no more cards than `limit` (the places the user's own preferences leave free).
 * Returns the answer with confidence capped and single-record cards marked tentative, or readable errors for
 * one repair request.
 */
export function parsePreferenceOutput(
  kind: ProfileKind,
  raw: string,
  records: readonly (CompanyInput | JobInput)[],
  limit = MAX_PREFERENCES
): PreferenceOutcome<PreferenceCards> {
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
  const parsed = (kind === 'company' ? CompanyPreferenceCards : JobPreferenceCards).safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }

  const answer = parsed.data as PreferenceCards
  const byId = new Map(records.map((r) => [r.id, r]))
  const errors: string[] = []
  const titles = new Map<string, number>()
  if (answer.preferences.length > limit)
    errors.push(`preferences: ${answer.preferences.length} cards, at most ${limit} allowed; keep the strongest`)
  answer.preferences.forEach((p, i) => {
    const at = `preferences.${i}`
    if (p.supportingIds.length === 0) errors.push(`${at}.supportingIds: cite at least one record`)
    for (const id of new Set(p.supportingIds)) {
      const r = byId.get(id)
      if (!r) errors.push(`${at}.supportingIds: ${id} is not one of the records`)
      else if (r.onlyName)
        errors.push(
          `${at}.supportingIds: record ${id} has only a name (no facts, no note); it cannot support a preference`
        )
      else if (!r.note && !pointsTo(kind, r.rating, p.direction))
        errors.push(
          `${at}.supportingIds: record ${id} is rated ${r.rating ?? 'none'} without a note; it does not support direction "${p.direction}"`
        )
    }
    for (const id of new Set(p.counterIds)) {
      if (!byId.has(id)) errors.push(`${at}.counterIds: ${id} is not one of the records`)
      else if (p.supportingIds.includes(id)) errors.push(`${at}.counterIds: ${id} is also a supporting record`)
    }
    const key = preferenceTitleKey(p.title)
    const same = titles.get(key)
    if (same !== undefined) errors.push(`${at}.title: repeats preferences.${same}; merge them into one card`)
    else titles.set(key, i)
  })
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) }

  return {
    ok: true,
    answer: {
      ...answer,
      preferences: answer.preferences.map((p) => {
        const capped = capConfidence(p)
        return { ...capped, tentative: p.tentative || new Set(p.supportingIds).size < 2 }
      })
    }
  }
}

function pointsTo(kind: ProfileKind, rating: number | null, direction: Preference['direction']): boolean {
  if (rating === null) return false
  return direction === 'more' ? rating >= POSITIVE_FROM[kind] : rating <= NEGATIVE_UP_TO[kind]
}
