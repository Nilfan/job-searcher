/**
 * Stage 4: interest areas — industries or narrower product areas the user wants the search to explore
 * (e.g. developer tools, observability). Shared by main and renderer; no zod here, the renderer imports this file.
 *
 * An area is separate from the preference profiles (what the user likes in companies and work) and from the
 * direction of one run (Stage 5). It is never a ban on other areas and never a hard rule.
 */

/** Who made the area: the user ("custom") or a model suggestion the user picked ("generated"). */
export const INTEREST_AREA_ORIGINS = ['custom', 'generated'] as const
export type InterestAreaOrigin = (typeof INTEREST_AREA_ORIGINS)[number]

export const MAX_AREA_NAME_LENGTH = 120
export const MAX_AREA_DESCRIPTION_LENGTH = 500
export const MAX_AREA_EXAMPLES = 10
export const MAX_AREA_EXAMPLE_LENGTH = 120

/** What the user can write or change: name, optional description and examples of products and tasks. */
export interface InterestAreaInput {
  name: string
  description: string
  examples: string[]
}

/** A model suggestion as it was returned, kept unchanged so a later edit is never shown as model output. */
export interface InterestAreaSuggestion {
  name: string
  /** Why it fits: the stored experience or wish it rests on. */
  basis: string
  examples: string[]
}

export interface InterestArea {
  id: number
  name: string
  description: string
  examples: string[]
  origin: InterestAreaOrigin
  /** Generated areas: the original suggestion; null for the user's own areas. */
  suggestion: InterestAreaSuggestion | null
  /** Switched-off areas stay saved and visible but are not passed to the search. */
  active: boolean
  createdAt: string
  updatedAt: string
  /** When the user last changed name, description or examples; null = never edited. */
  editedAt: string | null
}

/** Key for duplicate checks: case, punctuation and spacing ignored. "Dev tools" = "dev-tools" = "Dev  Tools". */
export function interestAreaKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Areas the search may use (Stages 5–6): switched-on only. */
export function activeInterestAreas(areas: readonly InterestArea[]): InterestArea[] {
  return areas.filter((a) => a.active)
}

/** Examples from a free-text field: one per line or comma-separated, trimmed, empty and repeated ones dropped. */
export function parseAreaExamples(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[\n,;]/)) {
    const value = raw.trim()
    const key = value.toLowerCase()
    if (!value || seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out
}
