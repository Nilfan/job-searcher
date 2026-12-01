/**
 * User feedback and record enums, shared by main and renderer. No zod here: the renderer imports this file.
 */

/** Company interest: 1–4 stars; null = not rated. Never derived from model output or list status. */
export const COMPANY_RATINGS = [1, 2, 3, 4] as const
/** Job interest: 1–5 stars; null = not rated. */
export const JOB_RATINGS = [1, 2, 3, 4, 5] as const

export function isCompanyRating(x: unknown): x is (typeof COMPANY_RATINGS)[number] {
  return (COMPANY_RATINGS as readonly unknown[]).includes(x)
}
export function isJobRating(x: unknown): x is (typeof JOB_RATINGS)[number] {
  return (JOB_RATINGS as readonly unknown[]).includes(x)
}

/** Where a company record came from. */
export const COMPANY_ORIGINS = [
  'legacy_list', // on the status list before schema v8
  'search', // created from a found job
  'user' // added by the user by name
] as const
export type CompanyOrigin = (typeof COMPANY_ORIGINS)[number]

/**
 * Is the posting itself real and current — independent of interest, of the user's application status and of
 * the company blacklist. A failed page load is "source_unavailable", never "closed".
 */
export const JOB_VALIDITY = [
  'unchecked',
  'open',
  'unconfirmed',
  'closed',
  'wrong_location',
  'duplicate',
  'source_unavailable',
  'not_found' // the posting does not exist (wrong link, never published): its data is not trusted
] as const
export type JobValidity = (typeof JOB_VALIDITY)[number]

/** The job is gone or never existed: hidden by default. Closed jobs still count as examples of interest. */
export const DEAD_VALIDITY = ['closed', 'not_found'] as const satisfies readonly JobValidity[]

/** Who set the validity: a search (from the posting) or the user by hand. */
export type ValiditySource = 'search' | 'user'

/** The two preference profiles: one learned from company ratings, one from job ratings. */
export const PROFILE_KINDS = ['company', 'job'] as const
export type ProfileKind = (typeof PROFILE_KINDS)[number]
