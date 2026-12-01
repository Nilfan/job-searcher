import { z } from 'zod'

/**
 * Preference profiles (Stage 3). Built on request only, from the user's own ratings and notes stored in the
 * database, by a model session with no web access. Every insight cites the records it rests on.
 *
 * The answer schemas are strict for Codex `outputSchema` (every field required, no extras). The app checks
 * the cited ids and caps the confidence itself after validation (see src/main/preferences/validate.ts).
 */

// Constants live in ./preference-constants (no zod, so the renderer can import them cheaply).
export * from './preference-constants'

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

/** JSON Schema for Codex `outputSchema`. */
export function preferenceJsonSchema(kind: 'company' | 'job'): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(kind === 'company' ? CompanyPreferenceAnswer : JobPreferenceAnswer, {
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
  product: string | null
  industry: string | null
  productType: string | null
  tasks: string[]
  stack: string[]
  hiringCountries: string[]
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

export type StoredProfileContent =
  | ({ kind: 'company'; answer: CompanyPreferenceAnswer } & ProfileMeta)
  | ({ kind: 'job'; answer: JobPreferenceAnswer } & ProfileMeta)

export const StoredProfileContent = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('company'),
    answer: CompanyPreferenceAnswer,
    preliminary: z.boolean(),
    recordCount: z.number(),
    truncated: z.number()
  }),
  z.object({
    kind: z.literal('job'),
    answer: JobPreferenceAnswer,
    preliminary: z.boolean(),
    recordCount: z.number(),
    truncated: z.number()
  })
])
