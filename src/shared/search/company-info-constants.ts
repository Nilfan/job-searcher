/**
 * Basic company information (Stage 3.6), shared by main and renderer. No zod here: the renderer imports this file.
 */

/** The minimum set of a company card. All five present = "Basic information". Stack is shown apart. */
export const BASIC_FIELDS = ['website', 'product', 'industry', 'productType', 'description'] as const
export type BasicField = (typeof BASIC_FIELDS)[number]

/** Fields a source can back, including the optional stack. */
export const SOURCED_FIELDS = [...BASIC_FIELDS, 'stack'] as const
export type SourcedField = (typeof SOURCED_FIELDS)[number]

/** Computed from the stored fields only; never set by the model, independent of rating, blacklist and errors. */
export const COMPLETENESS = ['empty', 'partial', 'basic'] as const
export type Completeness = (typeof COMPLETENESS)[number]

export type BasicValues = Record<BasicField, string | null>

/** Fields of the minimum set that hold no text. */
export function missingBasicFields(c: BasicValues): BasicField[] {
  return BASIC_FIELDS.filter((f) => !c[f]?.trim())
}

export function companyCompleteness(c: BasicValues): Completeness {
  const missing = missingBasicFields(c).length
  return missing === 0 ? 'basic' : missing === BASIC_FIELDS.length ? 'empty' : 'partial'
}

/**
 * Plan 7.17: what the list, the card and the filter show as "completeness". "needs_clarification" = the last lookup
 * found several organisations with this name and the user has not picked one since; otherwise the stored fields
 * decide. Separate from the list status, the rating and `companyCompleteness` (which only counts stored data).
 */
export const FILL_STATUSES = ['needs_clarification', ...COMPLETENESS] as const
export type FillStatus = (typeof FILL_STATUSES)[number]

export interface ClarifiableCompany extends BasicValues {
  lastFill: { outcome: string; at: string } | null
  facts: { identity?: { chosenAt: string } }
}

/** True while the last lookup was ambiguous and no organisation was picked after it. */
export function needsClarification(c: Pick<ClarifiableCompany, 'lastFill' | 'facts'>): boolean {
  if (c.lastFill?.outcome !== 'needs_clarification') return false
  const chosen = c.facts.identity?.chosenAt
  return !chosen || chosen < c.lastFill.at
}

export function companyFillStatus(c: ClarifiableCompany): FillStatus {
  return needsClarification(c) ? 'needs_clarification' : companyCompleteness(c)
}

/** Outcome of the last fill of one company. Kept apart from completeness: an error does not empty a card. */
export const FILL_OUTCOMES = ['filled', 'partial', 'needs_clarification', 'not_found', 'error'] as const
export type FillOutcome = (typeof FILL_OUTCOMES)[number]

/** A company the name may mean, offered when the name is ambiguous. */
export interface CompanyCandidate {
  name: string
  website: string | null
  note: string
}

export interface LastFill {
  outcome: FillOutcome
  at: string
  /** Short explanation: why clarification is needed, what was not found, or the error. */
  message: string
  candidates: CompanyCandidate[]
  model: string | null
}

/** Which source backs which field. `origin: "user"` = typed in by the user, no source. */
export interface FieldSource {
  field: SourcedField
  urls: string[]
  origin: 'research' | 'user'
}

/** Progress of one company in a fill run. */
export const FILL_ITEM_STATES = ['queued', 'running', 'skipped', 'cancelled', ...FILL_OUTCOMES] as const
export type FillItemState = (typeof FILL_ITEM_STATES)[number]

export interface FillItem {
  id: number
  name: string
  state: FillItemState
  /** Fields missing before the run (empty for a skipped company, or a complete one being updated). */
  missing: BasicField[]
  message: string | null
  /**
   * Update mode: fields the lookup found but did not save because the user changed them while it ran (their
   * edit is kept). Empty otherwise.
   */
  kept?: SourcedField[]
}

export interface FillRunState {
  running: boolean
  /** "Update existing information" was on: complete companies were researched too and fields could be replaced. */
  updateExisting: boolean
  model: string | null
  effort: string | null
  /** Plan 8.2: the account the run uses; missing = the one selected in the menu. */
  provider?: 'openai' | 'claude'
  startedAt: string | null
  finishedAt: string | null
  items: FillItem[]
}

/** What a run would do, without calling the model. */
export interface FillPlan {
  /** The mode the plan was made for. */
  updateExisting: boolean
  /** `missing` empty = complete company, researched only in update mode to replace what is there. */
  targets: { id: number; name: string; missing: BasicField[] }[]
  /** Already have every basic field: not researched (never in update mode). */
  skipped: { id: number; name: string }[]
}

/**
 * Basic fields and stack of a company as they were when its lookup started. In update mode a field is replaced
 * only if it still holds this value when the answer is saved: a change made meanwhile is the user's and is kept.
 */
export interface FillSnapshot {
  values: BasicValues
  /** JSON of the stored stack names, in order. */
  stack: string
}

/** Comparable form of a stored stack: names in order, case ignored. */
export function stackKey(stack: readonly { name: string }[]): string {
  return JSON.stringify(stack.map((x) => x.name.toLowerCase()))
}

/** Companies researched at the same time. */
export const FILL_CONCURRENCY = 2
/** Most companies in one run. */
export const FILL_MAX_COMPANIES = 50
/** Longest stored description. */
export const DESCRIPTION_MAX = 600
