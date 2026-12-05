import { appError, errorMessage } from '../../shared/errors'
import type { ProfileData, AiProvider } from '../../shared/types'
import type { AiGate } from '../ai-gate'
import type { AppDb } from '../db'
import type { ProgressFn, ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildResumeSummaryPrompt, buildResumeSummaryRepairPrompt } from './prompt'
import { parseResumeSummary, resumeSummaryJsonSchema } from './validate'

const DEFAULT_TIMEOUT_MS = 8 * 60_000

export interface ResumeSummaryServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of an account (default: the one selected in the menu). */
  canUse: (provider?: AiProvider) => Promise<boolean>
  timeoutMs?: number
  now?: () => Date
  /** The summary was saved: windows reload the profile. */
  onChanged?: () => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

export interface ResumeSummaryOutput {
  profile: ProfileData
  omitted: string[]
  unmatchedNumbers: string[]
  /** Plan 9.3: format rules still broken after the one fix (dates, an intro section). */
  formatIssues: string[]
}

/**
 * "Create summary" (plan 9.1), on request only. Reads the SAVED resume, asks the model chosen in the dialog in a
 * session with web access off, checks the answer (one repair at most) and saves the summary in place of the earlier
 * one, linked to the resume text it was made from. An error, a timeout or a cancel saves nothing: the earlier summary
 * (with the user's edits) stays.
 */
export class ResumeSummaryService {
  private running: AbortController | null = null

  constructor(private readonly deps: ResumeSummaryServiceDeps) {}

  get busy(): boolean {
    return this.running !== null
  }

  cancel(): void {
    this.running?.abort('cancelled')
  }

  async summarize(
    choice: { model: string | null; effort: string | null; provider?: AiProvider },
    onProgress: ProgressFn = () => {}
  ): Promise<ResumeSummaryOutput> {
    const { db, adapter } = this.deps
    if (this.running) throw appError('aiBusy')
    const resume = db.getResume()?.text.trim() ?? ''
    if (!resume) throw appError('summaryNeedsResume')

    // Claimed before any await, so a second click cannot start a parallel request.
    const release = this.deps.gate?.claim('resume_summary') ?? (() => {})
    const controller = new AbortController()
    this.running = controller
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse(choice.provider))) throw appError('signInFirst')
      const schema = resumeSummaryJsonSchema()
      const session = adapter.startSession({
        web: 'off',
        model: choice.model,
        effort: choice.effort,
        provider: choice.provider
      })
      onProgress('sent')
      const raw = await session.ask(buildResumeSummaryPrompt(resume), schema, controller.signal, onProgress)
      let outcome = parseResumeSummary(raw, resume)
      // One follow-up at most: for an invalid answer, or (plan 9.3) for dates or an intro section left in it.
      const problems = outcome.ok ? outcome.formatIssues : outcome.errors
      if (problems.length) {
        onProgress('repair', String(problems.length))
        const fixed = await session.ask(buildResumeSummaryRepairPrompt(problems), schema, controller.signal, onProgress)
        const second = parseResumeSummary(fixed, resume)
        // A failed fix of a usable first answer keeps the first answer.
        if (second.ok || !outcome.ok) outcome = second
      }
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      if (controller.signal.aborted) throw new Error('aborted')
      // Linked to the text that was summarized: a resume saved meanwhile makes the summary outdated at once.
      db.setResumeSummary(
        { text: outcome.summary, source: resume, model: choice.model, effort: choice.effort },
        this.deps.now?.() ?? new Date()
      )
      onProgress('done')
      this.deps.onChanged?.()
      return {
        profile: db.getProfile(),
        omitted: outcome.omitted,
        unmatchedNumbers: outcome.unmatchedNumbers,
        formatIssues: outcome.formatIssues
      }
    } catch (error) {
      const reason = controller.signal.reason
      if (reason === 'cancelled') throw appError('cancelled')
      if (reason === 'timeout') throw appError('timeout')
      const message = userMessage(error)
      throw message.startsWith('E:') ? new Error(message) : new Error(errorMessage('noAnswer', message))
    } finally {
      clearTimeout(timer)
      this.running = null
      release()
    }
  }
}
