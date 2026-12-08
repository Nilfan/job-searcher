/**
 * Clearing data on the user's request (Stage 3.9). Shared by main and renderer (no zod). Nothing here runs on its
 * own: a search, a new research series or a migration never deletes anything.
 */
import type { AiKind } from './ai-activity'

/** Parts the user can clear one by one. `all` = every part plus schedules. */
export const DATA_PARTS = [
  'companies',
  'jobs',
  'dropped',
  'history',
  'preferences',
  'resume',
  'wishes',
  'rules',
  'schedules',
  'all'
] as const
export type DataPart = (typeof DATA_PARTS)[number]

/** How much each part holds now, for the confirmation dialogs. Counted from the database, never from filters. */
export interface DataSummary {
  companies: { total: number; blacklisted: number; withFeedback: number }
  jobs: { total: number; withFeedback: number; salaryFacts: number; assessments: number }
  dropped: { total: number }
  history: { runs: number; directions: number; steps: number }
  preferences: { versions: number; custom: number; dismissed: number; industries: number }
  schedules: { total: number }
  /** Plan 9.1: `summary` = a resume summary is saved (it is cleared together with the resume). */
  resume: { present: boolean; fileName: string | null; summary: boolean }
  wishes: { set: boolean }
  rules: { set: boolean }
}

/**
 * ChatGPT tasks that read or write a part: while one runs, that part cannot be cleared, so a request that ends
 * afterwards cannot bring the deleted data back. A chat reply touches no stored data.
 */
export const BLOCKED_BY: Record<DataPart, readonly AiKind[]> = {
  companies: ['search', 'preferences', 'company_info', 'job_verify', 'job_import'],
  jobs: ['search', 'preferences', 'job_verify', 'company_info', 'salary', 'job_import'],
  dropped: ['search'],
  history: ['search'],
  preferences: ['preferences', 'search', 'interest_areas', 'job_import'],
  resume: ['search', 'job_verify', 'resume_summary', 'resume_roles', 'job_import'],
  wishes: ['search', 'job_verify', 'salary', 'job_import'],
  rules: ['search', 'job_verify', 'job_import'],
  schedules: ['search'],
  all: [
    'search',
    'preferences',
    'company_info',
    'job_verify',
    'interest_areas',
    'salary',
    'resume_summary',
    'resume_roles',
    'job_import'
  ]
}
