import { z } from 'zod'
import { RESUME_SUMMARY_MAX_CHARS } from '../../shared/types'

/** Plan 9.1: the strict answer schema of "Create summary". */
export const ResumeSummaryAnswer = z
  .object({
    summary: z.string().min(1).max(RESUME_SUMMARY_MAX_CHARS),
    omitted: z.array(z.string().min(1).max(300)).max(10)
  })
  .strict()

export function resumeSummaryJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(ResumeSummaryAnswer, { target: 'draft-7' }) as Record<
    string,
    unknown
  >
  return schema
}

/** A resume shorter than this may get a summary of about the same length (little to condense). */
const SHORT_RESUME = 2000

const numbers = (text: string) => text.match(/\d+/g) ?? []

/**
 * Numbers of the summary that the resume does not contain (each run of digits on its own: "2019–2023" → 2019, 2023).
 * A deterministic hint, not proof: the user checks them; the summary is not refused for them.
 */
export function unmatchedNumbers(summary: string, resume: string): string[] {
  const known = new Set(numbers(resume))
  return [...new Set(numbers(summary).filter((n) => !known.has(n)))].slice(0, 20)
}

/**
 * Plan 9.3: format rules the app can check itself. Years (employment dates) and an introductory "Summary"/"Profile"
 * section should not be there. Returned as issues: the service asks once for a fix and keeps the first answer if the
 * fix fails; the user sees what is left.
 */
export function formatIssues(summary: string): string[] {
  const issues: string[] = []
  const years = [...new Set(summary.match(/\b(?:19|20)\d{2}\b/g) ?? [])]
  if (years.length)
    issues.push(`"summary" contains years (${years.slice(0, 5).join(', ')}): leave out employment dates.`)
  const first =
    summary
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  if (/^[#*\s]*(summary|profile|about me|резюме|о себе|профиль|кратко)(?![\p{L}])/iu.test(first))
    issues.push('"summary" starts with an introductory Summary/Profile section: remove it.')
  return issues
}

export type ResumeSummaryOutcome =
  | { ok: true; summary: string; omitted: string[]; unmatchedNumbers: string[]; formatIssues: string[] }
  | { ok: false; errors: string[] }

/**
 * Parses and checks an answer: JSON, the strict schema, a non-empty text, and (for a resume long enough to condense)
 * a summary clearly shorter than the resume. Numbers missing from the resume are reported for review.
 */
export function parseResumeSummary(raw: string, resume: string): ResumeSummaryOutcome {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, errors: ['The answer is not valid JSON.'] }
  }
  const parsed = ResumeSummaryAnswer.safeParse(json)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`)
    }
  const summary = parsed.data.summary.replace(/\r\n?/g, '\n').trim()
  if (!summary) return { ok: false, errors: ['"summary" is empty.'] }
  if (resume.length >= SHORT_RESUME && summary.length >= resume.length * 0.9)
    return {
      ok: false,
      errors: [
        `"summary" has ${summary.length} characters, about as long as the resume (${resume.length}). Condense it.`
      ]
    }
  return {
    ok: true,
    summary,
    omitted: parsed.data.omitted.map((o) => o.trim()).filter(Boolean),
    unmatchedNumbers: unmatchedNumbers(summary, resume),
    formatIssues: formatIssues(summary)
  }
}
