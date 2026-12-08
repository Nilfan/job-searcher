import { z } from 'zod'
import { FILL_OUTCOMES, SOURCED_FIELDS } from './company-info-constants'
import { Evidence, FrontendShare, Location } from './result'
import type { SalaryKind } from './salary-constants'

/**
 * Stored records of the directed search (schema v8). One zod schema per JSON column: validated on write
 * and on read, so a broken value becomes "unknown" instead of crashing the app.
 * Unknown facts stay null or empty and are listed in `unknowns`; nothing is guessed.
 */

/** A source of a stored fact: where it was read and when. */
export const Source = z.strictObject({ url: z.string(), checkedAt: z.string() })
export type Source = z.infer<typeof Source>

// User feedback enums live in ./feedback (no zod, so the renderer can import them cheaply).
export * from './feedback'

// ---- company facts ----

export const CompanyFacts = z.strictObject({
  /** What engineers there work on: product tasks, user-facing interfaces. */
  tasks: z.array(z.string()),
  stack: z.array(z.strictObject({ name: z.string(), confirmed: z.boolean(), evidence: z.array(Evidence) })),
  /** Countries where the company hires engineers, each with evidence. */
  hiringGeography: z.array(z.strictObject({ country: z.string(), evidence: z.array(Evidence) })),
  sources: z.array(Source),
  /** Names of facts that were looked for and not found. */
  unknowns: z.array(z.string()),
  /** Which sources back which basic field (Stage 3.6); missing in records saved before it. */
  fieldSources: z
    .array(
      z.strictObject({
        field: z.enum(SOURCED_FIELDS),
        urls: z.array(z.string()),
        origin: z.enum(['research', 'user'])
      })
    )
    .default([]),
  /**
   * Plan 7.17: the organisation the user picked among the candidates of an ambiguous lookup. Later lookups research
   * this one only. Missing = never picked.
   */
  identity: z
    .strictObject({ name: z.string(), website: z.string().nullable(), note: z.string(), chosenAt: z.string() })
    .optional()
})
export type CompanyFacts = z.infer<typeof CompanyFacts>
export const EMPTY_COMPANY_FACTS: CompanyFacts = {
  tasks: [],
  stack: [],
  hiringGeography: [],
  sources: [],
  unknowns: [],
  fieldSources: []
}

/** Outcome of the last basic-information fill of a company (`companies.basic_info_json`). */
export const LastFill = z.strictObject({
  outcome: z.enum(FILL_OUTCOMES),
  at: z.string(),
  message: z.string(),
  candidates: z.array(z.strictObject({ name: z.string(), website: z.string().nullable(), note: z.string() })),
  model: z.string().nullable()
})
export type LastFill = z.infer<typeof LastFill>

// ---- job brief ----

/** Compact description of one job, kept with the job. Salary lives in salary facts, not here. */
export const JobBrief = z.strictObject({
  role: z.string().nullable(),
  locations: z.array(Location),
  level: z.string().nullable(),
  techStack: z.array(z.string()),
  product: z.string().nullable(),
  team: z.string().nullable(),
  responsibilities: z.array(z.string()),
  frontendTasks: z.array(z.string()),
  /** Frontend vs backend balance, only with evidence; never a guessed percentage. */
  frontendBackend: FrontendShare,
  autonomy: z.string().nullable(),
  requirements: z.array(z.string()),
  conditions: z.array(z.string()),
  sources: z.array(Source),
  briefedAt: z.string(),
  /** Names of fields that are not known. */
  unknowns: z.array(z.string()),
  /** "finding": copied from the stored search result, no new research. */
  origin: z.enum(['finding', 'research'])
})
export type JobBrief = z.infer<typeof JobBrief>

// ---- salary facts ----

export const SALARY_KINDS = [
  'job_posting_range', // stated in this posting
  'company_salary_guide', // company-wide guide
  'comparable_role', // same company, comparable role in the same country
  'employee_reported',
  'market_reference', // clearly labelled market benchmark, not an offer
  'estimate'
] as const satisfies readonly SalaryKind[]
export const SALARY_COMPONENTS = ['base', 'bonus', 'equity', 'total_compensation', 'b2b_rate'] as const
export const SALARY_PERIODS = ['year', 'month', 'day', 'hour'] as const
export const CONFIDENCE = ['high', 'medium', 'low'] as const

// ---- preference profiles, industries, directions, research steps ----

export const DIRECTION_MODES = ['auto', 'choose', 'custom', 'free'] as const
export const RESEARCH_STAGES = ['plan', 'discovery', 'verification', 'salary', 'ranking'] as const
export const STEP_STATUSES = ['running', 'done', 'failed', 'cancelled'] as const

/** Model assessment, three independent parts. Never written into user stars. */
export const ASSESSMENT_INTEREST = ['high', 'medium', 'low', 'unknown'] as const
export const ASSESSMENT_FIT = ['fits', 'violates', 'unclear'] as const
export const ASSESSMENT_CONFIRMATION = ['confirmed', 'partial', 'unconfirmed'] as const

/** SQL list literal of an enum, for CHECK constraints in migrations (constants only, never user input). */
export function sqlIn(values: readonly (string | number)[]): string {
  return values.map((v) => (typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`)).join(', ')
}
