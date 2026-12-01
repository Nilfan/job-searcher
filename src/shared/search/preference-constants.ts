/** Preference-profile constants shared by main and renderer. No zod here: the renderer imports this file. */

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
