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

/** Rules from the user's brief that are not on the form yet. */
export interface SearchCriteria {
  preferredRoles: string[]
  /** Titles without "Senior" are fine when the scope matches. */
  allowNonSeniorTitles: boolean
  /** At least one must be in the role's main production stack. */
  requiredFrameworksAnyOf: string[]
  excludedSeniority: string[]
  excludedRoleTypes: string[]
  interestingDomains: string[]
  excludedDomains: string[]
  /** Facts the model must never claim on the candidate's behalf, even if a job asks for them. */
  mustNotClaim: string[]
  /** User preference: exclude companies with confirmed Ukrainian origin, office or engineering center. */
  excludeUkraineLinkedCompanies: boolean
}

export type CompanyListStatus =
  | 'rejected' // the user was rejected: never suggest again
  | 'excluded' // excluded by the user or by a rule: never suggest again
  | 'known' // already in the user's list: suggest only a NEW matching role, marked as known
  | 'needs_clarification' // ambiguous name: do not merge with similar names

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
