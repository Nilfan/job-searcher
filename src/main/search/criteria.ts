import { normalizeCountryCodes } from '../../shared/search/countries'
import { EMPTY_CRITERIA, HARD_RULE_LISTS, type SearchCriteria } from '../../shared/search/request'

const MAX_ITEMS = 50
const MAX_ITEM_CHARS = 300

/** Trimmed, non-empty, unique (case-insensitive) strings, within size limits. */
function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim().replace(/\s+/g, ' ').slice(0, MAX_ITEM_CHARS)
    const key = text.toLowerCase()
    if (!text || seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= MAX_ITEMS) break
  }
  return out
}

const obj = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}

/**
 * Validates search rules from IPC or from the database. Unknown fields are dropped, missing ones get
 * the empty value: a missing rule means "no rule", never a hidden default.
 *
 * Plan 7.10: rules saved before it had a soft group. Its "Preferred roles" become the target roles when no target
 * roles are set (the migration moves them too); its "Interesting product domains" are not rules any more and are
 * not read here (see `retiredDomainsOf`).
 */
export function normalizeCriteria(input: unknown): SearchCriteria {
  const hard = obj(obj(input).hard)
  const soft = obj(obj(input).soft)
  const result: SearchCriteria = {
    hard: {
      ...EMPTY_CRITERIA.hard,
      excludedCompanyCountries: Array.isArray(hard.excludedCompanyCountries)
        ? normalizeCountryCodes(hard.excludedCompanyCountries)
        : // Before Stage 3.8 the rule was one checkbox for Ukraine: the same choice, kept (the migration rewrites it too).
          hard.excludeUkraineLinkedCompanies === true
          ? ['UA']
          : []
    }
  }
  for (const key of HARD_RULE_LISTS) result.hard[key] = cleanList(hard[key])
  if (!Array.isArray(hard.targetRoles)) result.hard.targetRoles = cleanList(soft.preferredRoles)
  return result
}

/** Plan 7.10: "Interesting product domains" of rules saved before it (history only, never sent to a search). */
export function retiredDomainsOf(input: unknown): string[] {
  return cleanList(obj(obj(input).soft).interestingDomains)
}

/** A list of short texts from the database or IPC: trimmed, non-empty, unique, within limits. */
export const cleanTexts = cleanList
