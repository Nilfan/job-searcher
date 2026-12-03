/**
 * Input of one search run. Built by the app from SQLite before every run
 * (resume, preferences, criteria, company list, history); Codex keeps no memory between runs.
 */

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'PLN', 'SEK', 'AMD'] as const
export type Currency = (typeof CURRENCIES)[number]

/** What the user fills in on the "Обо мне" page. */
export interface Preferences {
  /** Countries where the job may legally be done (office, hybrid or remote from there). Judged separately. */
  countries: string[]
  /** Desired minimum gross per year; null = not specified. */
  minSalary: number | null
  /** Always set: the currency of minSalary and of the user's expectations. */
  currency: Currency
  /** Free-text wishes: roles, domains, work mode, anything else. */
  wishes: string
}

export interface Resume {
  /** null when the user typed the text in the app. */
  fileName: string | null
  /** True when the user edited the text after it was extracted. */
  edited: boolean
  text: string
}

/**
 * Must-hold rules. A role that breaks one is dropped, however well it matches otherwise.
 * Countries (in Preferences) are hard rules too: each country is judged separately.
 */
export interface HardRules {
  /** At least one must be in the role's main production stack; empty = no framework rule. */
  requiredFrameworksAnyOf: string[]
  excludedSeniority: string[]
  excludedRoleTypes: string[]
  excludedDomains: string[]
  /**
   * Stage 3.8: ISO 3166-1 alpha-2 codes. Exclude a company with a CONFIRMED origin, office or engineering center
   * in any of these countries (one confirmed link is enough). Empty = the rule is off. Separate from the job
   * geography (Preferences.countries), industries and soft preferences.
   */
  excludedCompanyCountries: string[]
  /** Facts the model must never claim on the candidate's behalf, even if a job asks for them. */
  mustNotClaim: string[]
}

/**
 * Soft wishes: they guide ranking and never exclude a role on their own. The "preferred role type" choice
 * (plan 7.5) and the earlier "titles without Senior are fine" flag were removed; stored values are not read.
 */
export interface SoftCriteria {
  preferredRoles: string[]
  interestingDomains: string[]
}

/** Search rules stored in the profile and edited by the user. Nothing hidden is applied on top of them. */
export interface SearchCriteria {
  hard: HardRules
  soft: SoftCriteria
}

/** Every string list in SearchCriteria, for forms and validation. */
export const HARD_RULE_LISTS = [
  'requiredFrameworksAnyOf',
  'excludedSeniority',
  'excludedRoleTypes',
  'excludedDomains',
  'mustNotClaim'
] as const satisfies readonly (keyof HardRules)[]
export const SOFT_CRITERIA_LISTS = [
  'preferredRoles',
  'interestingDomains'
] as const satisfies readonly (keyof SoftCriteria)[]

export const EMPTY_CRITERIA: SearchCriteria = {
  hard: {
    requiredFrameworksAnyOf: [],
    excludedSeniority: [],
    excludedRoleTypes: [],
    excludedDomains: [],
    excludedCompanyCountries: [],
    mustNotClaim: []
  },
  soft: { preferredRoles: [], interestingDomains: [] }
}

export const COMPANY_LIST_STATUSES = [
  'rejected', // the user was rejected: never suggest again (blacklist)
  'excluded', // excluded by the user or by a rule: never suggest again (blacklist)
  'known', // already in the user's list: suggest only a NEW matching role, marked as known
  'needs_clarification', // ambiguous name: do not merge with similar names
  'applied', // the user applied to a job there (also set from job statuses)
  'interview' // the user is interviewing there (also set from job statuses)
] as const

export type CompanyListStatus = (typeof COMPANY_LIST_STATUSES)[number]

/** Who set a company's list status: the user by hand, or the rule over its jobs' application statuses. */
export type CompanyStatusSource = 'manual' | 'jobs'

/**
 * Statuses that are an explicit blacklist: such a company is never stored as a job, whatever the model says.
 * "known" is NOT a ban (only "not a new company"); "needs_clarification" only forbids merging similar names.
 * A low company rating (later) never adds a company here.
 */
export const BLACKLIST_STATUSES = ['rejected', 'excluded'] as const satisfies readonly CompanyListStatus[]

export function isBlacklisted(status: CompanyListStatus | null): boolean {
  return status !== null && (BLACKLIST_STATUSES as readonly string[]).includes(status)
}

export interface CompanyListEntry {
  name: string
  status: CompanyListStatus
  reason: string
}

/** Roles already stored, so the model does not report them as new. */
export interface SeenJob {
  company: string
  title: string
  url: string
  atsJobId: string | null
}

export interface SearchParams {
  /** ISO date-time of the run, used as "checked at". */
  now: string
  timezone: string
  /** Upper bound on reported roles; fewer (including zero) is expected. */
  maxJobs: number
  /** Upper bound on rejected candidates listed in the output. */
  maxRejected: number
  /** Language for free-text fields of the answer (summary, reasons, gaps, notes). */
  language: 'en' | 'ru'
}

export interface SearchRequest {
  resume: Resume | null
  preferences: Preferences
  criteria: SearchCriteria
  companies: CompanyListEntry[]
  seenJobs: SeenJob[]
  params: SearchParams
}
