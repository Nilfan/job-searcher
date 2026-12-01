import { normalizeCountryCodes } from '../../shared/search/countries'
import { EMPTY_CRITERIA, HARD_RULE_LISTS, SOFT_CRITERIA_LISTS, type SearchCriteria } from '../../shared/search/request'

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
    },
    soft: {
      ...EMPTY_CRITERIA.soft,
      allowNonSeniorTitles:
        typeof soft.allowNonSeniorTitles === 'boolean'
          ? soft.allowNonSeniorTitles
          : EMPTY_CRITERIA.soft.allowNonSeniorTitles
    }
  }
  for (const key of HARD_RULE_LISTS) result.hard[key] = cleanList(hard[key])
  for (const key of SOFT_CRITERIA_LISTS) result.soft[key] = cleanList(soft[key])
  return result
}
