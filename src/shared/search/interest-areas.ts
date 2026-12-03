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
  /** A short verbatim fragment of the resume, wishes or rules the basis rests on (checked by the app). */
  quote?: string
}

/** 4.2: at most this many suggestions per model answer. Not a limit on the saved list. */
export const MAX_AREA_SUGGESTIONS = 5
/** 4.2: examples of products and tasks per suggestion. */
export const MAX_SUGGESTION_EXAMPLES = 5
export const MAX_AREA_BASIS_LENGTH = 500
export const MAX_AREA_QUOTE_LENGTH = 200

/**
 * Suggestions waiting for the user's choice (4.3). Kept in the main process until picked or dismissed, so every
 * window shows the same list; never saved on their own and never switched on without an explicit pick.
 */
export interface InterestAreaSuggestState {
  running: boolean
  suggestions: InterestAreaSuggestion[]
  /** What the model said is missing in the profile for (better) suggestions. */
  missing: string[]
  /** When the shown suggestions were made; null = none. */
  at: string | null
}

/** Outcome of one "Suggest areas from my experience" click. */
export type InterestAreaSuggestResult =
  /** No resume, wishes, preferred roles or interesting domains: the model is not asked. */
  | { status: 'no_input' }
  /** The model found nothing it could ground in the profile; `missing` says what to add. */
  | { status: 'insufficient'; missing: string[] }
  /** `repeats`: suggestions dropped by the app because they repeat a saved area. */
  | { status: 'suggested'; count: number; repeats: number }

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
