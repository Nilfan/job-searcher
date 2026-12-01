import {
  SearchResult,
  searchResultJsonSchema,
  type JobFinding,
  type RejectedCandidate
} from '../../shared/search/result'
import { appError, errorMessage } from '../../shared/errors'
import { isBlacklisted } from '../../shared/search/request'
import { randomUUID } from 'node:crypto'
import type { Language, PromptPreview, RunSummary, RunTrigger } from '../../shared/types'
import { classifyError } from '../codex-chat'
import { droppedKey, type AppDb } from '../db'
import { confirmedCountryTie, countryTieReason } from './country-rule'
import type { AiGate } from '../ai-gate'
import type { ProgressFn, ResearchAdapter } from './adapters'
import { buildRepairPrompt, buildSearchPrompt } from './prompt'

const DEFAULT_TIMEOUT_MS = 30 * 60_000
/** A previewed prompt must be confirmed within this time. */
const PREVIEW_TTL_MS = 30 * 60_000

export type ParseOutcome = { ok: true; result: SearchResult } | { ok: false; errors: string[] }

/** Parses and validates the model's final message. Tolerates a ```json fence around the JSON. */
export function parseSearchOutput(raw: string): ParseOutcome {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const parsed = SearchResult.safeParse(value)
  if (parsed.success) return { ok: true, result: parsed.data }
  return {
    ok: false,
    errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
  }
}

/** A Codex error as a user-facing `E:<code>` message where one applies. */
export function userMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.startsWith('E:')) return message
  switch (classifyError(message)) {
    case 'usage_limit':
      return errorMessage('usageLimit', message)
    case 'not_logged_in':
      return errorMessage('notLoggedIn', message)
    case 'network':
      return errorMessage('network', message)
    default:
      return message
  }
}

export interface SearchServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Model chosen in settings, for the run record. */
  model: () => string | null
  /** Sign-in check; the fake adapter does not need it. */
  canUse: () => Promise<boolean>
  /** UI language; the model writes free-text fields in it. */
  language?: () => Language
  timeoutMs?: number
  timezone?: string
  /** Clock, replaceable in tests. */
  now?: () => Date
  /** Called for every run (manual or scheduled), e.g. to notify all windows. */
  onStarted?: (runId: number, trigger: RunTrigger) => void
  onFinished?: (run: RunSummary) => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

/** One search at a time: prompt from the database → Codex → validation (+1 repair) → company rules → SQLite. */
export class SearchService {
  private controller: AbortController | null = null
  /** The latest previewed prompt; only this one can be confirmed. */
  private preview_: {
    id: string
    prompt: string
    createdAt: Date
    lastRunId: number | null
    preferenceSet: string
  } | null = null

  constructor(private readonly deps: SearchServiceDeps) {}

  get running(): boolean {
    return this.controller !== null
  }

  cancel(): void {
    this.controller?.abort('cancelled')
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  /** Throws a user-facing error if a search cannot start now. */
  private async checkReady(options: { ignoreBusy?: boolean } = {}): Promise<void> {
    const { db, adapter } = this.deps
    if (this.controller && !options.ignoreBusy) throw appError('searchBusy')
    if (adapter.name === 'codex' && !(await this.deps.canUse())) throw appError('signInFirst')
    const profile = db.getProfile()
    if (!db.getResume() && !profile.preferences.wishes.trim()) throw appError('needResumeOrWishes')
    if (profile.preferences.countries.length === 0) throw appError('needCountry')
  }

  /** The prompt as it would be sent now, built from the database. */
  buildPrompt(): string {
    const { db } = this.deps
    return buildSearchPrompt({
      resume: db.getResume(),
      preferences: db.getProfile().preferences,
      criteria: db.getCriteria(),
      companies: db.listCompanies(),
      seenJobs: db.seenJobs(),
      params: {
        now: this.now().toISOString(),
        timezone: this.deps.timezone ?? 'Asia/Yerevan',
        maxJobs: 5,
        maxRejected: 15,
        language: this.deps.language?.() ?? 'en'
      }
    })
  }

  /** Builds the prompt for a manual search and keeps it until it is confirmed with run(…, previewId). */
  async preview(): Promise<PromptPreview> {
    await this.checkReady()
    const prompt = this.buildPrompt()
    const createdAt = this.now()
    const id = randomUUID()
    this.preview_ = { id, prompt, createdAt, lastRunId: this.deps.db.lastRunId(), preferenceSet: this.preferenceSet() }
    return {
      id,
      prompt,
      schemaChars: JSON.stringify(searchResultJsonSchema()).length,
      model: this.deps.model(),
      createdAt: createdAt.toISOString()
    }
  }

  /**
   * Revisions of both effective preference sets (Stage 3.7) and the search rules (Stage 3.8): any change to them
   * outdates a prepared prompt.
   */
  private preferenceSet(): string {
    // The hard rules too (Stage 3.8: changing the exclusion countries needs a new preview).
    return `${this.deps.db.preferenceSetRevision('company')}:${this.deps.db.preferenceSetRevision('job')}:${JSON.stringify(this.deps.db.getCriteria())}`
  }

  /**
   * The confirmed preview's prompt; refuses an unknown, old, or outdated one (another run happened since, or the
   * preferences the search would use changed).
   */
  private takePreview(previewId: string): string {
    const p = this.preview_
    if (!p || p.id !== previewId) throw appError('promptExpired')
    this.preview_ = null
    const stale =
      this.now().getTime() - p.createdAt.getTime() > PREVIEW_TTL_MS ||
      this.deps.db.lastRunId() !== p.lastRunId ||
      this.preferenceSet() !== p.preferenceSet
    if (stale) throw appError('promptExpired')
    return p.prompt
  }

  /**
   * Runs a search. A manual run sends exactly the prompt the user confirmed (previewId);
   * a scheduled run builds the prompt itself.
   */
  async run(onProgress: ProgressFn, trigger: RunTrigger = 'manual', previewId?: string): Promise<RunSummary> {
    const { db, adapter } = this.deps
    if (this.controller) throw appError('searchBusy')
    // Claim the "running" slot and the app-wide ChatGPT gate synchronously, before any await.
    const release = this.deps.gate?.claim('search', trigger === 'schedule' ? 'schedule' : 'manual') ?? (() => {})
    const controller = new AbortController()
    this.controller = controller
    let prompt: string
    try {
      await this.checkReady({ ignoreBusy: true })
      prompt = previewId ? this.takePreview(previewId) : this.buildPrompt()
    } catch (e) {
      this.controller = null
      release()
      throw e
    }

    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const runId = db.startRun(adapter.name, this.deps.model(), trigger, this.now(), prompt)
    this.deps.onStarted?.(runId, trigger)
    let rawOutput: string | null = null

    try {
      const schema = searchResultJsonSchema()
      // The search itself researches the web; offline tasks (e.g. building preferences) use web: 'off'.
      const session = adapter.startSession({ web: 'live' })

      onProgress('sent')
      rawOutput = await session.ask(prompt, schema, controller.signal, onProgress)
      let outcome = parseSearchOutput(rawOutput)
      if (!outcome.ok) {
        onProgress('repair', String(outcome.errors.length))
        rawOutput = await session.ask(buildRepairPrompt(outcome.errors), schema, controller.signal, onProgress)
        outcome = parseSearchOutput(rawOutput)
      }
      if (!outcome.ok) {
        db.finishRun(
          runId,
          {
            status: 'failed',
            error: errorMessage('schemaFailedTwice', outcome.errors.slice(0, 5).join('; ')),
            rawOutput
          },
          this.now()
        )
        const failed = db.getRun(runId)!
        this.deps.onFinished?.(failed)
        return failed
      }

      // App rule: a blacklisted company ("rejected"/"excluded") is never stored as a job, whatever the model said.
      const rejected: RejectedCandidate[] = [...outcome.result.rejected]
      const droppedFindings = new Map<string, JobFinding>()
      const countries = db.getCriteria().hard.excludedCompanyCountries
      let stored = 0
      for (const job of outcome.result.jobs) {
        const status = db.companyStatus(job.company)
        if (isBlacklisted(status)) {
          const candidate: RejectedCandidate = {
            company: job.company,
            title: job.title,
            url: job.url,
            summary: job.summary,
            locations: job.locations.map((l) => l.text),
            techStack: job.techStack,
            reason: 'company_on_list',
            details: `Dropped by the app: company is on the list with status "${status}"`
          }
          rejected.push(candidate)
          droppedFindings.set(droppedKey(candidate), job)
          continue
        }
        // App rule (Stage 3.8): a confirmed, evidenced link to an excluded country drops the job. Only the job:
        // the company's stars, notes and list status stay as they are.
        const tie = confirmedCountryTie(job, countries)
        if (tie) {
          const candidate: RejectedCandidate = {
            company: job.company,
            title: job.title,
            url: job.url,
            summary: job.summary,
            locations: job.locations.map((l) => l.text),
            techStack: job.techStack,
            reason: 'company_country',
            details: `Dropped by the app: ${countryTieReason(tie)}`
          }
          rejected.push(candidate)
          droppedFindings.set(droppedKey(candidate), job)
          continue
        }
        db.upsertJob(runId, job, adapter.name === 'fake')
        stored++
      }
      db.recordDropped(runId, rejected, this.now(), droppedFindings)
      onProgress('done', String(stored))
      db.finishRun(
        runId,
        {
          status: 'completed',
          notes: outcome.result.notes,
          queries: outcome.result.queries,
          rejected,
          rawOutput
        },
        this.now()
      )
    } catch (error) {
      const reason = controller.signal.reason
      db.finishRun(
        runId,
        {
          status: reason === 'cancelled' ? 'cancelled' : 'failed',
          error:
            reason === 'cancelled'
              ? errorMessage('cancelled')
              : reason === 'timeout'
                ? errorMessage('timeout')
                : userMessage(error),
          rawOutput
        },
        this.now()
      )
    } finally {
      clearTimeout(timer)
      this.controller = null
      release()
    }
    const summary = db.getRun(runId)!
    this.deps.onFinished?.(summary)
    return summary
  }
}
