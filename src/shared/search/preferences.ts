import { z } from 'zod'
import {
  COMPANY_ASPECTS,
  JOB_ASPECTS,
  MAX_PREFERENCES,
  PREFERENCE_DIRECTIONS,
  PROFILE_FORMAT,
  type PreferenceDirection
} from './preference-constants'

/**
 * Preference profiles (Stage 3, card format since Stage 3.5). Built on request only, from the user's own ratings and notes stored in the
 * database, by a model session with no web access. Every insight cites the records it rests on.
 *
 * The answer schemas are strict for Codex `outputSchema` (every field required, no extras). The app checks
 * the cited ids and caps the confidence itself after validation (see src/main/preferences/validate.ts).
 */

// Constants live in ./preference-constants (no zod, so the renderer can import them cheaply).
export * from './preference-constants'

// ---- Stage 3 section format: read-only, for versions saved before Stage 3.5 ----

const MAX_INSIGHTS = 12

export const Insight = z.strictObject({
  /** Short, concrete: "Developer tools for data teams", not "interesting products". */
  statement: z.string(),
  attitude: z.enum(['attracts', 'repels']),
  /** Ids of the records (from the input list) this rests on; at least one. */
  supportingIds: z.array(z.number().int()),
  /** Why the records support it; quote the user's notes where they say it. */
  explanation: z.string(),
  confidence: z.enum(['high', 'medium', 'low']),
  /** What is missing to be surer. */
  gaps: z.array(z.string())
})
export type Insight = z.infer<typeof Insight>

const insights = z.array(Insight).max(MAX_INSIGHTS)

export const CompanyPreferenceAnswer = z.strictObject({
  summary: z.string(),
  industries: insights,
  products: insights,
  tasks: insights,
  /** Positive and negative properties of companies (attitude says which). */
  traits: insights,
  /** Directions worth searching next, derived from the above. */
  directions: insights,
  /** What the ratings do not tell yet. */
  gaps: z.array(z.string())
})
export type CompanyPreferenceAnswer = z.infer<typeof CompanyPreferenceAnswer>

export const JobPreferenceAnswer = z.strictObject({
  summary: z.string(),
  responsibilities: insights,
  /** Product and frontend tasks: what the user builds and for whom. */
  productTasks: insights,
  stack: insights,
  /** Ownership and autonomy. */
  ownership: insights,
  team: insights,
  workFormat: insights,
  /** Properties to avoid. */
  avoid: insights,
  gaps: z.array(z.string())
})
export type JobPreferenceAnswer = z.infer<typeof JobPreferenceAnswer>

// ---- Stage 3.5: separate, ready conclusions ----

const Confidence = z.enum(['high', 'medium', 'low'])

function preferenceItem<A extends readonly [string, ...string[]]>(aspects: A) {
  return z.strictObject({
    /** Short card title: "Observability companies", "Food delivery". */
    title: z.string(),
    /** The ready conclusion in one sentence: "Prefers companies in observability". */
    conclusion: z.string(),
    /** "more": suggest such records more often; "less": lower their priority (never a ban). */
    direction: z.enum(PREFERENCE_DIRECTIONS),
    /** Kind of the common feature the examples share. */
    aspect: z.enum(aspects),
    /** Why the records support it, briefly; quote the user's notes where they say it. */
    explanation: z.string(),
    /** Ids of the records it rests on (from the input list); at least one. */
    supportingIds: z.array(z.number().int()),
    /** Ids of rated records that point the other way; empty when none. */
    counterIds: z.array(z.number().int()),
    confidence: Confidence,
    /** Weak but grounded: a hint to check, not a conclusion to rely on. */
    tentative: z.boolean(),
    /** What limits it: missing facts, contradicting examples, a narrower reading. */
    caveats: z.array(z.string())
  })
}

export const CompanyPreference = preferenceItem(COMPANY_ASPECTS)
export const JobPreference = preferenceItem(JOB_ASPECTS)
export type Preference = z.infer<typeof CompanyPreference> | z.infer<typeof JobPreference>

function preferenceAnswer<T extends z.ZodType>(item: T) {
  return z.strictObject({
    /** Two or three sentences; when there are no preferences, why. */
    summary: z.string(),
    preferences: z.array(item).max(MAX_PREFERENCES),
    /** What the ratings do not tell yet: missing facts, contradictions. */
    gaps: z.array(z.string())
  })
}

export const CompanyPreferenceCards = preferenceAnswer(CompanyPreference)
export const JobPreferenceCards = preferenceAnswer(JobPreference)
export interface PreferenceCards {
  summary: string
  preferences: Preference[]
  gaps: string[]
}

/** JSON Schema for Codex `outputSchema`. */
export function preferenceJsonSchema(kind: 'company' | 'job'): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(kind === 'company' ? CompanyPreferenceCards : JobPreferenceCards, {
    target: 'draft-7'
  }) as Record<string, unknown>
  return schema
}

// ---- inputs: what the model sees (built by the app from the database) ----

/** A rated or noted company, with the facts stored about it. */
export interface CompanyInput {
  id: number
  name: string
  /** 1–4, or null when only a note exists. */
  rating: number | null
  note: string | null
  /** No note and no stored facts: the rating alone says nothing about why. Cannot support a preference. */
  onlyName: boolean
  website: string | null
  product: string | null
  industry: string | null
  productType: string | null
  /** Short description of the product (Stage 3.6). */
  description: string | null
  /** Confirmed stack only. Tasks and hiring geography are not sent (Stage 3.6: not needed for company preferences). */
  stack: string[]
  /** Titles of jobs found at this company (context only). */
  jobTitles: string[]
}

/** A rated or noted job, with its stored brief. Closed jobs are still examples of interest. */
export interface JobInput {
  id: number
  title: string
  company: string
  /** 1–5, or null when only a note exists. */
  rating: number | null
  note: string | null
  /** No note and no brief or summary, only the title. Cannot support a preference. */
  onlyName: boolean
  closed: boolean
  role: string | null
  product: string | null
  team: string | null
  responsibilities: string[]
  frontendTasks: string[]
  techStack: string[]
  frontendShare: string
  autonomy: string | null
  locations: string[]
  requirements: string[]
  conditions: string[]
  summary: string
}

/** What a stored profile keeps besides the answer: how much it rests on. */
export interface ProfileMeta {
  /** Fewer records than PRELIMINARY_BELOW: a first sketch, not a profile to rely on. */
  preliminary: boolean
  recordCount: number
  /** Rated records left out because of the size limit (most recently rated are kept). */
  truncated: number
}

const meta = { preliminary: z.boolean(), recordCount: z.number(), truncated: z.number() }

/**
 * A saved profile. `format: 2` (Stage 3.5) holds separate preference cards. Versions without `format` were
 * built in the Stage 3 section format: they stay readable, and are never converted into cards.
 */
export type StoredProfileContent =
  | ({ format: typeof PROFILE_FORMAT; kind: 'company' | 'job'; answer: PreferenceCards } & ProfileMeta)
  | ({ format?: undefined; kind: 'company'; answer: CompanyPreferenceAnswer } & ProfileMeta)
  | ({ format?: undefined; kind: 'job'; answer: JobPreferenceAnswer } & ProfileMeta)

export const StoredProfileContent = z.union([
  z.object({ format: z.literal(PROFILE_FORMAT), kind: z.literal('company'), answer: CompanyPreferenceCards, ...meta }),
  z.object({ format: z.literal(PROFILE_FORMAT), kind: z.literal('job'), answer: JobPreferenceCards, ...meta }),
  z.object({ format: z.undefined().optional(), kind: z.literal('company'), answer: CompanyPreferenceAnswer, ...meta }),
  z.object({ format: z.undefined().optional(), kind: z.literal('job'), answer: JobPreferenceAnswer, ...meta })
]) as unknown as z.ZodType<StoredProfileContent>

/** The content holds separate preference cards (Stage 3.5), not the old section format. */
export function hasCards(
  content: StoredProfileContent
): content is Extract<StoredProfileContent, { format: typeof PROFILE_FORMAT }> {
  return content.format === PROFILE_FORMAT
}

/**
 * Preferences as the search will get them (Stage 5/6): each a separate conclusion with what it rests on.
 * Cards the user switched off are left out. "more" raises priority, "less" lowers it; neither is a hard rule, and hard rules are checked on their own.
 * The old section format gives nothing: it has to be rebuilt first.
 */
export function searchSignals(
  content: StoredProfileContent,
  records: (CompanyInput | JobInput)[],
  /** Indexes of cards the user switched off: they are not passed on. */
  disabled: readonly number[] = []
): {
  title: string
  conclusion: string
  direction: PreferenceDirection
  tentative: boolean
  confidence: Preference['confidence']
  basis: { id: number; label: string; rating: number | null; note: string | null }[]
}[] {
  if (!hasCards(content)) return []
  const byId = new Map(records.map((r) => [r.id, r]))
  const off = new Set(disabled)
  return content.answer.preferences
    .flatMap((p, i) => (off.has(i) ? [] : [p]))
    .map((p) => ({
      title: p.title,
      conclusion: p.conclusion,
      direction: p.direction,
      tentative: p.tentative,
      confidence: p.confidence,
      basis: p.supportingIds.flatMap((id) => {
        const r = byId.get(id)
        return r
          ? [{ id, label: 'name' in r ? r.name : `${r.title} — ${r.company}`, rating: r.rating, note: r.note }]
          : []
      })
    }))
}
