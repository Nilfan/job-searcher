/**
 * Stage 8: how a found job relates to what the candidate asked for, in three parts the app keeps apart. Shared by
 * main and renderer (no zod). Stored per run in `job_assessments`; never written into the user's stars.
 */

export type InterestLevel = 'high' | 'medium' | 'low' | 'unknown'
/** Hard rules and countries: "violates" is never made up for by a high interest. */
export type ConstraintsFit = 'fits' | 'unclear' | 'violates'
/** How well the facts are confirmed at the employer's own source. */
export type Confirmation = 'confirmed' | 'partial' | 'unconfirmed'

/** Why the rule fit is not simply "fits". */
export type ConstraintNote = 'rule_violated' | 'rule_unclear' | 'country_none' | 'country_unclear' | 'work_auth'

export interface PreferenceEffect {
  /** The id the prompt gave it: C1… company preferences, J1… job preferences, A1… interest areas. */
  id: string
  kind: 'company' | 'job' | 'area'
  text: string
  direction: 'more' | 'less' | null
  effect: 'supports' | 'against'
  reason: string
}

export interface JobAssessment {
  /** The run it was made in; null for a single job's verification. */
  runId: number | null
  /** The model's estimate, for ordering only. Not the user's stars, not a chance of being hired. */
  interest: InterestLevel
  constraintsFit: ConstraintsFit
  confirmation: Confirmation
  /** Reasons of the interest level, as the model gave them. */
  reasons: string[]
  direction: { status: 'matches' | 'partly' | 'no' | 'not_applicable'; reason: string }
  /** Preferences and areas the role speaks for or against, resolved to their text. Unknown ids are left out. */
  preferences: PreferenceEffect[]
  hardRules: { rule: string; status: 'met' | 'violated' | 'unclear'; reason: string }[]
  constraintNotes: ConstraintNote[]
  createdAt: string
}

const FIT_ORDER: ConstraintsFit[] = ['fits', 'unclear', 'violates']
const INTEREST_ORDER: InterestLevel[] = ['high', 'medium', 'low', 'unknown']
const CONFIRMATION_ORDER: Confirmation[] = ['confirmed', 'partial', 'unconfirmed']

/**
 * Sort key, smaller first: rule fit, then interest, then confirmation. A violation stays below every role that
 * fits or is unclear, however high its interest. A job without an assessment goes last.
 */
export function assessmentRank(a: JobAssessment | null): number[] {
  if (!a) return [FIT_ORDER.length, INTEREST_ORDER.length, CONFIRMATION_ORDER.length]
  return [
    FIT_ORDER.indexOf(a.constraintsFit),
    INTEREST_ORDER.indexOf(a.interest),
    CONFIRMATION_ORDER.indexOf(a.confirmation)
  ]
}

export function compareRank(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Jobs from the best match to the weakest (stable for equal ranks). */
export function rankJobs<T extends { assessment: JobAssessment | null }>(jobs: readonly T[]): T[] {
  return jobs
    .map((job, i) => ({ job, i, key: assessmentRank(job.assessment) }))
    .sort((x, y) => compareRank(x.key, y.key) || x.i - y.i)
    .map((x) => x.job)
}

export const ASSESSMENT_VERSION = 'stage8-1'
