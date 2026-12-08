import { z } from 'zod'
import { JOB_IMPORT_OUTCOMES } from './job-import-constants'
import { JobFinding } from './result'

export * from './job-import-constants'

/**
 * Plan 4.8: adding ONE job by its URL. The model opens that link, says what the page really is and, only for a
 * confirmed concrete posting, returns its full record (the same contract as a search finding). Strict for the Codex
 * `outputSchema`.
 *
 * - "job": the page (or the official page it leads to) is one concrete posting; "finding" is filled.
 * - "not_a_job": the page was read, but it is not one concrete posting (home page, a list of jobs, an article).
 * - "unavailable": the page could not be read (403, timeout, empty or JavaScript-only) and the same posting was not
 *   found at an official source. This proves neither that the role is closed nor that it does not exist.
 *
 * Whether the posting is open, closed or fits the candidate is a separate matter: "finding.liveness", the country
 * fits and the assessment say that.
 */
export const JobImportAnswer = z.strictObject({
  outcome: z.enum(JOB_IMPORT_OUTCOMES),
  /** One or two sentences: what the page is, or why it could not be read. */
  reason: z.string(),
  /** URLs actually opened, in order: the given link, redirects, the official page of the same role. */
  pagesRead: z.array(z.string()),
  /** The full record of this one role; null unless outcome is "job". */
  finding: JobFinding.nullable(),
  /** What could not be checked (blocked page, missing data); empty when everything was read. */
  notes: z.string()
})
export type JobImportAnswer = z.infer<typeof JobImportAnswer>

export function jobImportJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(JobImportAnswer, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}
