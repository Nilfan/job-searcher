import { z } from 'zod'
import { JobFinding } from './result'

/**
 * Answer of verifying one job the user added by hand (from dropped jobs): the full record of that role,
 * checked at its own link against the candidate's profile and rules. Strict for Codex `outputSchema`.
 */
export const JobVerifyAnswer = z.strictObject({
  finding: JobFinding,
  /** What could not be checked (blocked page, missing data); empty when everything was read. */
  notes: z.string()
})
export type JobVerifyAnswer = z.infer<typeof JobVerifyAnswer>

export function jobVerifyJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(JobVerifyAnswer, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}
