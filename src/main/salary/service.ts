import { appError, errorMessage, parseErrorMessage } from '../../shared/errors'
import { countryCode, countryName, geographyName, isCountryCode } from '../../shared/search/countries'
import {
  SALARY_CONCURRENCY,
  SALARY_MAX_JOBS,
  salaryResearchJsonSchema,
  type SalaryItem,
  type SalaryPlan,
  type SalaryRunState,
  type SalaryTarget
} from '../../shared/search/salary'
import type { JobRow, Language, AiProvider } from '../../shared/types'
import type { AppDb } from '../db'
import type { AiGate } from '../ai-gate'
import type { ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildSalaryPrompt, buildSalaryRepairPrompt, type SalaryJobInput } from './prompt'
import { parseSalaryOutput } from './validate'

const DEFAULT_TIMEOUT_MS = 6 * 60_000
/** Errors after which the next jobs would fail the same way: the run stops. */
const STOP_RUN = new Set(['usageLimit', 'notLoggedIn', 'signInFirst', 'claudeUnavailable'])

export interface SalaryServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of an account (default: the one selected in the menu). */
  canUse: (provider?: AiProvider) => Promise<boolean>
  language?: () => Language
  /** Limit for one job (searches, pages and the answer). */
  timeoutMs?: number
  now?: () => Date
  /** The run state changed: windows update the progress. */
  onState?: (state: SalaryRunState) => void
  /** A job's salary information was saved. */
  onJobChanged?: () => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

const IDLE: SalaryRunState = { running: false, model: null, effort: null, startedAt: null, finishedAt: null, items: [] }

const target = (job: JobRow): SalaryTarget => ({
  id: job.id,
  title: job.title,
  company: job.company,
  known: job.salaries.length > 0
})

/** The ISO codes an amount may apply to: the job's own countries, else the candidate's countries. */
export function salaryCountries(job: JobRow, candidate: readonly string[]): string[] {
  const own = [
    ...new Set(
      job.finding.locations.map((l) => (l.country ? countryCode(l.country) : null)).filter((c): c is string => !!c)
    )
  ]
  return own.length ? own : candidate.filter(isCountryCode)
}

/**
 * Researches the expected salary of selected jobs (Stage 7), on the user's request only. A short web lookup per
 * job, with the model and effort the user chose, at most SALARY_CONCURRENCY at a time. Jobs that already have
 * salary information (from their posting or earlier research) are skipped without a model call. Each job is
 * validated and saved on its own: an error, a cancel or a usage limit keeps what was already saved. With `refresh`
 * (plan 7.14) known salaries are looked up again; their amounts are only replaced by a new "found" answer. Never runs a
 * job search or a company fill.
 */
export class SalaryService {
  private state: SalaryRunState = IDLE
  private controller: AbortController | null = null

  constructor(private readonly deps: SalaryServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  get busy(): boolean {
    return this.state.running
  }

  current(): SalaryRunState {
    return this.state
  }

  /**
   * Which of these jobs would be researched and which skipped. No model call. Known salaries are skipped unless
   * `refresh` (plan 7.14: the user explicitly asked to look them up again).
   */
  plan(ids: number[], refresh = false): SalaryPlan {
    const plan: SalaryPlan = { targets: [], skipped: [] }
    for (const id of [...new Set(ids)]) {
      const job = this.deps.db.getJob(id)
      if (!job) continue
      if (job.salaries.length > 0 && !refresh) plan.skipped.push(target(job))
      else plan.targets.push(target(job))
    }
    return plan
  }

  cancel(): void {
    this.controller?.abort('cancelled')
  }

  private set(change: Partial<SalaryRunState>): void {
    this.state = { ...this.state, ...change }
    this.deps.onState?.(this.state)
  }

  private setItem(id: number, change: Partial<SalaryItem>): void {
    this.set({ items: this.state.items.map((i) => (i.id === id ? { ...i, ...change } : i)) })
  }

  /**
   * Runs the research. Returns the final state; all jobs skipped = no model call. Throws only before the run
   * starts (busy, too many jobs, not signed in).
   */
  async fill(
    ids: number[],
    choice: { model: string | null; effort: string | null; provider?: AiProvider },
    refresh = false
  ): Promise<SalaryRunState> {
    const { adapter } = this.deps
    if (this.state.running) throw appError('salaryBusy')
    const plan = this.plan(ids, refresh)
    if (plan.targets.length > SALARY_MAX_JOBS) throw appError('badId', `at most ${SALARY_MAX_JOBS}`)
    const started = this.now().toISOString()
    const skipped: SalaryItem[] = plan.skipped.map((s) => ({ ...s, state: 'skipped', message: null }))
    if (plan.targets.length === 0) {
      this.set({ ...choice, running: false, startedAt: started, finishedAt: started, items: skipped })
      return this.state
    }
    // Claimed before the first await, so nothing else can start a ChatGPT request meanwhile.
    const release = this.deps.gate?.claim('salary') ?? (() => {})
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse(choice.provider))) throw appError('signInFirst')
      if (this.state.running) throw appError('salaryBusy')
    } catch (e) {
      release()
      throw e
    }

    const controller = new AbortController()
    this.controller = controller
    this.set({
      ...choice,
      running: true,
      startedAt: started,
      finishedAt: null,
      items: [...plan.targets.map((t) => ({ ...t, state: 'queued' as const, message: null })), ...skipped]
    })

    const queue = [...plan.targets]
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        if (controller.signal.aborted) break
        await this.fillOne(next.id, choice, controller, refresh)
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(SALARY_CONCURRENCY, queue.length) }, worker))
    } finally {
      // Jobs not reached keep what they had.
      this.set({
        running: false,
        finishedAt: this.now().toISOString(),
        items: this.state.items.map((i) =>
          i.state === 'queued' || i.state === 'running' ? { ...i, state: 'cancelled' } : i
        )
      })
      this.controller = null
      release()
    }
    return this.state
  }

  private async fillOne(
    id: number,
    choice: { model: string | null; effort: string | null; provider?: AiProvider },
    run: AbortController,
    refresh: boolean
  ): Promise<void> {
    const { db, adapter } = this.deps
    // Read again: a search may have found the salary in the posting since the plan.
    const job = db.getJob(id)
    if (!job) return this.setItem(id, { state: 'error', message: errorMessage('notFound') })
    if (job.salaries.length > 0 && !refresh) return this.setItem(id, { state: 'skipped', message: null })

    this.setItem(id, { state: 'running' })
    const controller = new AbortController()
    const onAbort = () => controller.abort(run.signal.reason)
    run.signal.addEventListener('abort', onAbort)
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      const candidate = db.getProfile().preferences.countries
      const countries = salaryCountries(job, candidate)
      const input: SalaryJobInput = {
        company: job.company,
        companyWebsite: job.finding.companyWebsite,
        title: job.title,
        url: job.url,
        level: job.brief?.level ?? null,
        // The job's own countries when the posting states them; otherwise the prompt names the candidate's.
        jobCountries: salaryCountries(job, []).map((c) => countryName(c, 'en')),
        locations: job.finding.locations.map((l) => l.text),
        candidateCountries: candidate.map(geographyName),
        techStack: job.techStack,
        responsibilities: job.brief?.responsibilities ?? [],
        summary: job.finding.summary
      }
      const session = adapter.startSession({
        web: 'live',
        model: choice.model,
        effort: choice.effort,
        provider: choice.provider
      })
      const schema = salaryResearchJsonSchema()
      const prompt = buildSalaryPrompt(input, {
        now: this.now().toISOString(),
        language: this.deps.language?.() ?? 'en'
      })
      const noop = () => {}
      let outcome = parseSalaryOutput(await session.ask(prompt, schema, controller.signal, noop), countries)
      if (!outcome.ok)
        outcome = parseSalaryOutput(
          await session.ask(buildSalaryRepairPrompt(outcome.errors), schema, controller.signal, noop),
          countries
        )
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      const saved = db.applySalaryResearch(id, outcome.answer, choice.model, this.now(), refresh)
      this.setItem(id, { state: saved, message: saved === 'skipped' ? null : outcome.answer.explanation || null })
      if (saved !== 'skipped') this.deps.onJobChanged?.()
    } catch (error) {
      const reason = controller.signal.reason
      // Cancelled by the user, or the run stopped because another job hit the usage limit: no error is stored.
      if (reason === 'cancelled' || reason === 'stopped') return this.setItem(id, { state: 'cancelled', message: null })
      const message =
        reason === 'timeout'
          ? errorMessage('timeout')
          : (() => {
              const m = userMessage(error)
              return m.startsWith('E:') ? m : errorMessage('noAnswer', m)
            })()
      db.recordSalaryError(id, message, choice.model, this.now())
      this.setItem(id, { state: 'error', message })
      this.deps.onJobChanged?.()
      const code = parseErrorMessage(message)?.code
      if (code && STOP_RUN.has(code)) run.abort('stopped')
    } finally {
      clearTimeout(timer)
      run.signal.removeEventListener('abort', onAbort)
    }
  }
}
