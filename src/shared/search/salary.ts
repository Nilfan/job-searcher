import { z } from 'zod'
import { CONFIDENCE, SALARY_COMPONENTS, SALARY_PERIODS } from './records'

/**
 * Answer of researching the expected salary of ONE job (Stage 7). Strict for Codex `outputSchema` (every field
 * required, no extras). Every amount must be found in a source; nothing is estimated by the model.
 */

export * from './salary-constants'

/** How an amount relates to the job: its own posting, a comparable role, or regional statistics. */
export const SALARY_ANSWER_BASES = ['posting', 'comparable_role', 'regional'] as const

export const SalaryAmount = z.strictObject({
  basis: z.enum(SALARY_ANSWER_BASES),
  component: z.enum(SALARY_COMPONENTS),
  min: z.number().nullable(),
  max: z.number().nullable(),
  /** ISO 4217, e.g. EUR. */
  currency: z.string(),
  period: z.enum(SALARY_PERIODS),
  /** Country the amount applies to (name or ISO code). Must be this job's country. */
  country: z.string(),
  /** Level the amount applies to, as the source states it. */
  level: z.string().nullable(),
  /** comparable_role: the company, role, level and region compared with. Null otherwise. */
  comparison: z.string().nullable(),
  /** regional: the role, region, date and kind of sample, as published. Null otherwise. */
  sample: z.string().nullable(),
  /** How the compared role or data differ from this job; null for the job's own posting. */
  differences: z.string().nullable(),
  /** Date of the data as the source publishes it; null when not stated. */
  publishedAt: z.string().nullable(),
  sourceUrl: z.string(),
  /** Short verbatim fragment of the source that states the amount. */
  quote: z.string(),
  confidence: z.enum(CONFIDENCE)
})
export type SalaryAmount = z.infer<typeof SalaryAmount>

export const SalaryResearchAnswer = z.strictObject({
  /** "found": at least one amount with a source; "insufficient": no usable published data, no amounts. */
  outcome: z.enum(['found', 'insufficient']),
  amounts: z.array(SalaryAmount),
  /** Two or three sentences: what was found and where, or why nothing could be used. */
  explanation: z.string(),
  /** What was looked for and not found. */
  unknowns: z.array(z.string())
})
export type SalaryResearchAnswer = z.infer<typeof SalaryResearchAnswer>

export function salaryResearchJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(SalaryResearchAnswer, { target: 'draft-7' }) as Record<
    string,
    unknown
  >
  return schema
}

// ---- stored JSON columns, validated on read ----

/** jobs.salary_research_json */
export const StoredSalaryResearch = z.strictObject({
  outcome: z.enum(['found', 'insufficient', 'error']),
  at: z.string(),
  message: z.string(),
  model: z.string().nullable()
})

/** salary_facts.basis_json */
export const StoredSalaryBasisNote = z.strictObject({
  comparison: z.string().nullable(),
  sample: z.string().nullable(),
  differences: z.string().nullable(),
  publishedAt: z.string().nullable()
})
