import { geographyName } from '../../shared/search/countries'
import { appError, errorMessage } from '../../shared/errors'
import { jobVerifyJsonSchema } from '../../shared/search/verify'
import type { Language } from '../../shared/types'
import type { AppDb } from '../db'
import type { AiGate } from '../ai-gate'
import type { ResearchAdapter } from '../search/adapters'
import { confirmedCountryTie, countryTieReason } from '../search/country-rule'
import { userMessage } from '../search/service'
import { assessFinding, violatedRule } from '../search/assess'
import { buildJobVerifyPrompt, buildJobVerifyRepairPrompt } from './prompt'
import { parseJobVerifyOutput } from './validate'

const DEFAULT_TIMEOUT_MS = 10 * 60_000

export interface JobVerifyServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of the account selected in the menu. */
  canUse: () => Promise<boolean>
  language?: () => Language
  timezone?: string
  timeoutMs?: number
  now?: () => Date
  /** The job being verified changed (started, finished): windows update the button. */
  onState?: (jobId: number | null) => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

/**
 * Verifies one job the user added by hand (from dropped jobs), on request only: a web session opens the job's
 * own link and checks it against the candidate's profile and rules, like a search does for the roles it
 * reports. The validated record is saved onto that job; a failure or cancel saves nothing.
 */
export class JobVerifyService {
  private current: { jobId: number; controller: AbortController } | null = null

  constructor(private readonly deps: JobVerifyServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  /** The job being verified now, or null. */
  get verifying(): number | null {
    return this.current?.jobId ?? null
  }

  cancel(): void {
    this.current?.controller.abort('cancelled')
  }

  async verify(jobId: number): Promise<{ notes: string }> {
    const { db, adapter } = this.deps
    if (this.current) throw appError('verifyBusy')
    const job = db.getJob(jobId)
    if (!job) throw appError('notFound')
    if (!job.url) throw appError('noUrl')
    const profile = db.getProfile()
    // The names the prompt lists (codes → English names): the answer has one country fit per name, in order.
    const countries = profile.preferences.countries.map(geographyName)
    if (countries.length === 0) throw appError('needCountry')

    const release = this.deps.gate?.claim('job_verify') ?? (() => {})
    const controller = new AbortController()
    // Claimed before any await, so a second click cannot start a parallel check.
    this.current = { jobId, controller }
    this.deps.onState?.(jobId)
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse())) throw appError('signInFirst')
      const prompt = buildJobVerifyPrompt(
        { resume: db.getResume(), preferences: profile.preferences, criteria: db.getCriteria() },
        {
          url: job.url,
          title: job.title,
          company: job.company,
          locations: job.finding.locations.map((l) => l.text),
          summary: job.finding.summary
        },
        {
          now: this.now().toISOString(),
          timezone: this.deps.timezone ?? 'Asia/Yerevan',
          language: this.deps.language?.() ?? 'en'
        }
      )
      const schema = jobVerifyJsonSchema()
      const session = adapter.startSession({ web: 'live' })
      const noop = () => {}
      let outcome = parseJobVerifyOutput(await session.ask(prompt, schema, controller.signal, noop), countries)
      if (!outcome.ok)
        outcome = parseJobVerifyOutput(
          await session.ask(buildJobVerifyRepairPrompt(outcome.errors), schema, controller.signal, noop),
          countries
        )
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      db.applyVerifiedJob(jobId, outcome.answer.finding, this.now())
      // Stage 8: no run and no preferences here: rule fit and confirmation, interest as the model estimated it.
      db.saveJobAssessment(jobId, assessFinding(outcome.answer.finding, [], null, this.now().toISOString()))
      // The user added this job by hand, so it stays; the country rule (Stage 3.8) is reported, not applied.
      const tie = confirmedCountryTie(outcome.answer.finding, db.getCriteria().hard.excludedCompanyCountries)
      const rule = tie ? `Breaks your company-country rule: ${countryTieReason(tie)}.` : ''
      const hard = violatedRule(outcome.answer.finding)
      const hardNote = hard ? `Breaks your hard rule "${hard.rule}": ${hard.reason}.` : ''
      return { notes: [rule, hardNote, outcome.answer.notes].filter(Boolean).join('\n') }
    } catch (error) {
      const reason = controller.signal.reason
      if (reason === 'cancelled') throw appError('cancelled')
      if (reason === 'timeout') throw appError('timeout')
      const message = userMessage(error)
      throw message.startsWith('E:') ? new Error(message) : new Error(errorMessage('noAnswer', message))
    } finally {
      clearTimeout(timer)
      this.current = null
      release()
      this.deps.onState?.(null)
    }
  }
}
