import { z } from 'zod'
import {
  MAX_AREA_BASIS_LENGTH,
  MAX_AREA_EXAMPLE_LENGTH,
  MAX_AREA_NAME_LENGTH,
  MAX_AREA_QUOTE_LENGTH,
  MAX_AREA_SUGGESTIONS,
  MAX_SUGGESTION_EXAMPLES,
  interestAreaKey,
  type InterestAreaSuggestion
} from '../../shared/search/interest-areas'
import type { AreaSuggestInput } from './prompt'

/** The strict answer schema (plan 4.2): at most five cards, nothing else. */
export const AreaSuggestionAnswer = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            name: z.string().min(1).max(MAX_AREA_NAME_LENGTH),
            basis: z.string().min(1).max(MAX_AREA_BASIS_LENGTH),
            quote: z.string().min(1).max(MAX_AREA_QUOTE_LENGTH),
            examples: z.array(z.string().min(1).max(MAX_AREA_EXAMPLE_LENGTH)).min(1).max(MAX_SUGGESTION_EXAMPLES)
          })
          .strict()
      )
      .max(MAX_AREA_SUGGESTIONS),
    missing: z.array(z.string().min(1).max(300)).max(5)
  })
  .strict()

export type AreaSuggestionAnswer = z.infer<typeof AreaSuggestionAnswer>

export function areaSuggestionJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(AreaSuggestionAnswer, { target: 'draft-7' }) as Record<
    string,
    unknown
  >
  return schema
}

/** Text for the quote check: case, punctuation and spacing ignored. */
const loose = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export type AreaSuggestOutcome =
  | { ok: true; suggestions: InterestAreaSuggestion[]; missing: string[]; repeats: number }
  | { ok: false; errors: string[] }

/**
 * Parses and checks an answer:
 * - JSON and the strict schema (at most five suggestions);
 * - every quote is found in the profile that was sent (so the basis rests on something the candidate wrote);
 * - no two suggestions with the same name (case, punctuation and spacing ignored).
 * A suggestion that repeats a saved area is not an error: the app drops it and counts it.
 */
export function parseAreaSuggestions(raw: string, input: AreaSuggestInput, existing: string[]): AreaSuggestOutcome {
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
  const parsed = AreaSuggestionAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }

  const profile = loose(
    [input.resume ?? '', input.wishes, ...input.preferredRoles, ...input.interestingDomains].join('\n')
  )
  const errors: string[] = []
  const names = new Map<string, number>()
  parsed.data.suggestions.forEach((s, i) => {
    const quote = loose(s.quote)
    if (!quote || !profile.includes(quote))
      errors.push(`suggestions.${i}.quote: "${s.quote}" is not in the profile; copy the words exactly`)
    const key = interestAreaKey(s.name)
    if (!key) errors.push(`suggestions.${i}.name: empty`)
    const same = names.get(key)
    if (same !== undefined) errors.push(`suggestions.${i}.name: repeats suggestions.${same}; keep one`)
    else names.set(key, i)
  })
  if (errors.length) return { ok: false, errors }

  const saved = new Set(existing.map(interestAreaKey))
  const fresh = parsed.data.suggestions.filter((s) => !saved.has(interestAreaKey(s.name)))
  return {
    ok: true,
    suggestions: fresh.map((s) => ({
      name: s.name.trim().replace(/\s+/g, ' '),
      basis: s.basis.trim(),
      quote: s.quote.trim(),
      examples: [...new Set(s.examples.map((x) => x.trim()).filter(Boolean))]
    })),
    missing: parsed.data.missing.map((m) => m.trim()).filter(Boolean),
    repeats: parsed.data.suggestions.length - fresh.length
  }
}
