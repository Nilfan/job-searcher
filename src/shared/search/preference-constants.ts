/** Preference-profile constants shared by main and renderer. No zod here: the renderer imports this file. */

/** Sections of the Stage 3 profile format (kept to show versions built before Stage 3.5). */
export const COMPANY_SECTIONS = ['industries', 'products', 'tasks', 'traits', 'directions'] as const
export const JOB_SECTIONS = [
  'responsibilities',
  'productTasks',
  'stack',
  'ownership',
  'team',
  'workFormat',
  'avoid'
] as const

/** Below this many rated or noted records a profile is marked preliminary. */
export const PRELIMINARY_BELOW = 5
/** Most records sent to the model in one build. */
export const MAX_PROFILE_RECORDS = 150

/**
 * Stage 3.5: a profile is a list of separate, ready conclusions. Stage 3.7: at most this many entries per profile
 * in total, the user's own and generated, switched off included.
 */
export const MAX_PREFERENCES = 10
/** Version of the stored profile content. Versions without the field are the Stage 3 section format. */
export const PROFILE_FORMAT = 2
/** Stage 3.7: longest text of a preference the user writes. */
export const MAX_CUSTOM_PREFERENCE_LENGTH = 500

/** How a preference changes the search: suggest such records more often, or lower their priority. */
export const PREFERENCE_DIRECTIONS = ['more', 'less'] as const
export type PreferenceDirection = (typeof PREFERENCE_DIRECTIONS)[number]

/** What the common feature of the examples is. Not a fixed list of categories: only the kind of feature. */
export const COMPANY_ASPECTS = [
  'industry',
  'product_area',
  'company_type',
  'product_type',
  'audience',
  'stack',
  'work',
  'other'
] as const
export const JOB_ASPECTS = [
  'responsibilities',
  'product_area',
  'frontend_tasks',
  'stack',
  'ownership',
  'team',
  'work_format',
  'seniority',
  'other'
] as const

/**
 * Lowest rating that counts as interest, highest that counts as a negative signal (a 3-star job is "okay":
 * neither). Records with a note can support either direction: the note says why.
 */
export const POSITIVE_FROM = { company: 3, job: 4 } as const
export const NEGATIVE_UP_TO = { company: 2, job: 2 } as const

/** Key for "the same card" across versions and for duplicate titles: case and punctuation ignored. */
export function preferenceTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
