/**
 * Expected salary of selected jobs (Stage 7), shared by main and renderer. No zod here: the renderer imports this
 * file. The zod answer schema is in ./salary.
 */

/** Stored kinds of a salary amount (salary_facts.kind); the same list as SALARY_KINDS in ./records. */
export type SalaryKind =
  | 'job_posting_range'
  | 'company_salary_guide'
  | 'comparable_role'
  | 'employee_reported'
  | 'market_reference'
  | 'estimate'

/**
 * What an amount is based on, as the user sees it:
 * - posting: stated in this job's own posting (the employer's offer);
 * - comparable: published pay of a comparable role (same company first, else another employer), not an offer;
 * - regional: published statistics for a comparable role in the region, not an offer;
 * - estimate: an estimate kept from a search before Stage 7; never produced by salary research.
 */
export const SALARY_BASES = ['posting', 'comparable', 'regional', 'estimate'] as const
export type SalaryBasis = (typeof SALARY_BASES)[number]

export function salaryBasis(kind: SalaryKind): SalaryBasis {
  switch (kind) {
    case 'job_posting_range':
      return 'posting'
    case 'company_salary_guide':
    case 'comparable_role':
    case 'employee_reported':
      return 'comparable'
    case 'market_reference':
      return 'regional'
    case 'estimate':
      return 'estimate'
  }
}

/** Explanation kept with a researched amount (salary_facts.basis_json); null fields are unknown. */
export interface SalaryBasisNote {
  /** Comparable role: the company, role, level and region it was compared with. */
  comparison: string | null
  /** Regional statistics: the role, region, date and kind of sample, as published. */
  sample: string | null
  /** How the compared role or data differ from this job (country, level, company, compensation type). */
  differences: string | null
  /** Date of the data as the source publishes it, when known. */
  publishedAt: string | null
}

/** Outcome of the last salary research of a job (jobs.salary_research_json). Not a salary by itself. */
export const SALARY_OUTCOMES = ['found', 'insufficient', 'error'] as const
export type SalaryOutcome = (typeof SALARY_OUTCOMES)[number]

export interface SalaryResearch {
  outcome: SalaryOutcome
  at: string
  /** Short explanation: what was found, why nothing could be used, or the error. */
  message: string
  model: string | null
}

/** Progress of one job in a salary run. */
export const SALARY_ITEM_STATES = ['queued', 'running', 'skipped', 'cancelled', ...SALARY_OUTCOMES] as const
export type SalaryItemState = (typeof SALARY_ITEM_STATES)[number]

export interface SalaryTarget {
  id: number
  title: string
  company: string
  /** Plan 7.14: the job already has salary information (posting or earlier research). */
  known: boolean
}

export interface SalaryItem extends SalaryTarget {
  state: SalaryItemState
  message: string | null
}

export interface SalaryRunState {
  running: boolean
  model: string | null
  effort: string | null
  /** Plan 8.2: the account the run uses; missing = the one selected in the menu. */
  provider?: 'openai' | 'claude'
  startedAt: string | null
  finishedAt: string | null
  items: SalaryItem[]
}

/** What a run would do, without calling the model. */
export interface SalaryPlan {
  /**
   * Queued jobs to research: those with no salary information yet, plus (plan 7.14, only when the user asked to
   * look up known salaries again) those that already have it (`known`).
   */
  targets: SalaryTarget[]
  /** Queued jobs that already have salary information and are left out (the re-check option is off). */
  skipped: SalaryTarget[]
}

/** Jobs researched at the same time. */
export const SALARY_CONCURRENCY = 2
/** Most jobs in one run. */
export const SALARY_MAX_JOBS = 50

// ---- comparison with the user's wish ----

/** The part of a stored amount the comparison reads. */
export interface ComparableAmount {
  kind: SalaryKind
  component: 'base' | 'bonus' | 'equity' | 'total_compensation' | 'b2b_rate'
  min: number | null
  max: number | null
  currency: string
  period: 'year' | 'month' | 'day' | 'hour'
}

/**
 * - no_wish: the user set no minimum salary;
 * - unknown: no salary information; never a reason to reject the job;
 * - meets / partly / below: the range is above, around or under the wish;
 * - uncertain: amounts exist but cannot be compared (another currency, period or type of compensation). No
 *   currency conversion is done.
 */
export type SalaryVerdict = 'no_wish' | 'unknown' | 'meets' | 'partly' | 'below' | 'uncertain'

export interface SalaryComparison {
  verdict: SalaryVerdict
  /** The basis of the amounts compared: a comparison with a reference is not about the employer's offer. */
  basis: SalaryBasis | null
  /** For "uncertain": what does not match the wish. */
  mismatch: 'currency' | 'period' | 'component' | null
}

const BASIS_ORDER: SalaryBasis[] = ['posting', 'comparable', 'regional', 'estimate']

/**
 * Compares stored amounts with the user's minimum (gross per year in their currency), deterministically:
 * the strongest basis present is used (posting first), base pay over total compensation. Only amounts per year in
 * the same currency are compared; anything else is "uncertain". Information only: nothing is rejected by it.
 */
export function compareSalary(
  amounts: readonly ComparableAmount[],
  wish: { minSalary: number | null; currency: string }
): SalaryComparison {
  if (wish.minSalary === null) return { verdict: 'no_wish', basis: null, mismatch: null }
  if (amounts.length === 0) return { verdict: 'unknown', basis: null, mismatch: null }
  const basis = BASIS_ORDER.find((b) => amounts.some((a) => salaryBasis(a.kind) === b))!
  const group = amounts.filter((a) => salaryBasis(a.kind) === basis && (a.min !== null || a.max !== null))
  const base = group.filter((a) => a.component === 'base')
  const pay = base.length ? base : group.filter((a) => a.component === 'total_compensation')
  if (pay.length === 0) return { verdict: 'uncertain', basis, mismatch: 'component' }
  const yearly = pay.filter((a) => a.period === 'year')
  if (yearly.length === 0) return { verdict: 'uncertain', basis, mismatch: 'period' }
  const same = yearly.find((a) => a.currency.trim().toUpperCase() === wish.currency.trim().toUpperCase())
  if (!same) return { verdict: 'uncertain', basis, mismatch: 'currency' }
  const low = same.min ?? same.max!
  const high = same.max ?? same.min!
  const verdict = high < wish.minSalary ? 'below' : low >= wish.minSalary ? 'meets' : 'partly'
  return { verdict, basis, mismatch: null }
}
