import type { AiKind } from './ai-activity'
import type { JobImportResult } from './search/job-import-constants'

/**
 * Plan 4.8 addendum: one entry of the notification center — a warning or an error of a FINISHED AI task. A fully
 * successful task and a task the user stopped make no entry. Shared by main and renderer (no zod). The texts are
 * stored as data (raw `E:` errors, the task's own result) and translated where they are shown.
 */
export interface AppNotification {
  /** Increasing in the order the tasks finished. */
  id: number
  level: 'warning' | 'error'
  /** The task, shown as its title ("Adding a job by URL"). */
  kind: AiKind
  finishedAt: string
  /** The link the task was about, if any (e.g. the job URL). */
  url: string | null
  /** An error: the raw user-facing message (`E:<code>|<detail>` or plain text). */
  error: string | null
  /** Adding a job by URL: the result that needs attention (nothing added, or added with mismatches). */
  jobImport: JobImportResult | null
  /** A batch task (company information, salaries): the items that failed, by name, with their message. */
  items: { name: string; message: string }[]
}

/** Entries kept for the current run of the app, at most (the oldest go first). */
export const NOTIFICATIONS_MAX = 200
