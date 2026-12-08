/**
 * Input of one search run. Built by the app from SQLite before every run
 * (resume, preferences, criteria, company list, history); Codex keeps no memory between runs.
 */

import type { Currency } from './currencies'

/** Plan 7.16: the currency list lives in `currencies.ts` (codes, EN/RU names, approximate conversion). */
export { CURRENCIES, isCurrency, type Currency } from './currencies'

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
  /** Plan 9.1: "summary" = `text` is the candidate's checked summary of the resume, not the full text. */
  kind?: 'full' | 'summary'
}

/**
 * Must-hold rules. A role that breaks one is dropped, however well it matches otherwise.
 * Countries (in Preferences) are hard rules too: each country is judged separately.
 */
export interface HardRules {
  /**
   * Plan 7.10: the roles being searched ("Target roles", formerly the soft "Preferred roles"). Non-empty = a role must
   * match at least one by the real work it involves (common equivalent titles count, a literal title match is not
   * required); empty = no role restriction.
   */
  targetRoles: string[]
  /** At least one must be in the role's main production stack; empty = no framework rule. */
  requiredFrameworksAnyOf: string[]
  excludedSeniority: string[]
  excludedRoleTypes: string[]
  excludedDomains: string[]
  /**
   * Stage 3.8: ISO 3166-1 alpha-2 codes. Exclude a company with a CONFIRMED origin, office or engineering center
   * in any of these countries (one confirmed link is enough). Empty = the rule is off. Separate from the job
   * geography (Preferences.countries) and from the role rules (plan 7.10: shown as company restrictions).
   */
  excludedCompanyCountries: string[]
  /** Facts the model must never claim on the candidate's behalf, even if a job asks for them (shown with the resume). */
  mustNotClaim: string[]
}

/**
 * Search rules stored in the profile and edited by the user. Nothing hidden is applied on top of them.
 * Plan 7.10: there is no separate soft-rules group any more. Soft influence comes from the free-text wishes, the
 * interest areas and the company/job preferences. The former "Preferred roles" are `hard.targetRoles`; the former
 * "Interesting product domains" are kept as history only (ProfileData.retiredDomains) and never sent.
 */
export interface SearchCriteria {
  hard: HardRules
}

/** Every string list in SearchCriteria, for forms and validation. */
export const HARD_RULE_LISTS = [
  'targetRoles',
  'requiredFrameworksAnyOf',
  'excludedSeniority',
  'excludedRoleTypes',
  'excludedDomains',
  'mustNotClaim'
] as const satisfies readonly (keyof HardRules)[]

/** Plan 7.10: the lists shown together as "Role search rules" (mustNotClaim is shown with the resume). */
export const ROLE_RULE_LISTS = [
  'targetRoles',
  'requiredFrameworksAnyOf',
  'excludedSeniority',
  'excludedRoleTypes',
  'excludedDomains'
] as const satisfies readonly (typeof HARD_RULE_LISTS)[number][]

export const EMPTY_CRITERIA: SearchCriteria = {
  hard: {
    targetRoles: [],
    requiredFrameworksAnyOf: [],
    excludedSeniority: [],
    excludedRoleTypes: [],
    excludedDomains: [],
    excludedCompanyCountries: [],
    mustNotClaim: []
  }
}

/**
 * Company statuses in the order of the interaction with the employer (plan 3.10). The order is for display only:
 * a company is never moved down the list on its own, and "excluded" is not a step after "rejected".
 */
export const COMPANY_LIST_STATUSES = [
  'known', // saved, no application yet: the initial state of every company; not a ban
  'applied', // the user applied to a job there (also set from job statuses); not a ban
  'interview', // the user is interviewing there (also set from job statuses); not a ban
  'rejected', // the employer rejected the user ("Rejected me"): blacklist
  'excluded' // the user explicitly excluded the company: blacklist, never lifted by job statuses
] as const

export type CompanyListStatus = (typeof COMPANY_LIST_STATUSES)[number]

/** The state every new company starts in (replaces the former "not on the list" and empty status). */
export const DEFAULT_COMPANY_STATUS: CompanyListStatus = 'known'

/** Who set a company's status: the user by hand, or the rule over its jobs' application statuses; null = default. */
export type CompanyStatusSource = 'manual' | 'jobs'

/**
 * Statuses that are an explicit blacklist: such a company is never stored as a job, whatever the model says.
 * "Rejected me" (the employer's decision) and "Excluded" (the user's decision) both block repeat searches.
 * "known", "applied" and "interview" are not a ban. A low company rating never adds a company here.
 */
export const BLACKLIST_STATUSES = ['rejected', 'excluded'] as const satisfies readonly CompanyListStatus[]

export function isBlacklisted(status: CompanyListStatus | null): boolean {
  return status !== null && (BLACKLIST_STATUSES as readonly string[]).includes(status)
}

export interface CompanyListEntry {
  name: string
  status: CompanyListStatus
  /** The name is ambiguous: never merge it with similar names (separate from the status, plan 3.10). */
  ambiguousName?: true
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
  /** Stage 6: the most batches the run may use (stated in the prompt). */
  maxBatches?: number
}

/** A preference as the search gets it (Stage 5): the user's own wish or an unchanged model conclusion. */
export interface PromptSignal {
  origin: 'user' | 'model'
  text: string
  direction: 'more' | 'less'
  tentative: boolean
}

export interface SearchRequest {
  resume: Resume | null
  preferences: Preferences
  criteria: SearchCriteria
  companies: CompanyListEntry[]
  seenJobs: SeenJob[]
  /** Stage 6: stored roles left out of the prompt (only the latest are listed); local de-duplication sees all. */
  seenJobsOmitted?: number
  /** Stage 5: switched-on preferences of both profiles (empty = none used). */
  signals?: { company: PromptSignal[]; job: PromptSignal[] }
  /** Stage 5: switched-on interest areas. */
  areas?: { name: string; description: string; examples: string[] }[]
  /**
   * Stage 5: "auto" (text empty: the model chooses), "choose" (picked options) or "custom" (the user's text).
   * Plan 7.14: "free" (text empty: no direction for this run).
   */
  direction?: { mode: 'auto' | 'choose' | 'custom' | 'free'; text: string }
  /** Stage 5: recent directions, to try something different. */
  history?: {
    at: string
    mode: string
    text: string
    /** Stage 6: what that run really searched (compact). */
    done?: { directions: { text: string; outcome: string; reason: string }[]; queries: string[]; employers: string[] }
  }[]
  params: SearchParams
}
