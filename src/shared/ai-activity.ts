/** What is using ChatGPT right now. Shared by main and renderer (no zod). */
export const AI_KINDS = [
  'search',
  'preferences',
  'company_info',
  'job_verify',
  'chat',
  'interest_areas',
  'directions',
  'salary',
  'resume_summary',
  'resume_roles',
  // Plan 4.8: adding one job by its URL.
  'job_import'
] as const
export type AiKind = (typeof AI_KINDS)[number]

export interface AiActivity {
  kind: AiKind
  /** "schedule" only for a scheduled search. */
  trigger: 'manual' | 'schedule'
  startedAt: string
}
