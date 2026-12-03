import {
  SearchResult,
  searchResultJsonSchema,
  type JobFinding,
  type RejectedCandidate
} from '../../shared/search/result'
import { appError, errorMessage } from '../../shared/errors'
import { isBlacklisted } from '../../shared/search/request'
import {
  initialDraft,
  launchChanges,
  type LaunchChange,
  type LaunchParams,
  type LaunchPreview,
  type LaunchState
} from '../../shared/search/launch'
import { randomUUID } from 'node:crypto'
import type { Language, RunSummary, RunTrigger } from '../../shared/types'
import { classifyError } from '../codex-chat'
import { companyKey, droppedKey, type AppDb } from '../db'
import { confirmedCountryTie, countryTieReason } from './country-rule'
import type { AiGate } from '../ai-gate'
import type { ProgressFn, ResearchAdapter } from './adapters'
import { buildRepairPrompt, buildSearchPrompt } from './prompt'
import { launchFingerprint, launchRequest, normalizeLaunchParams, runBlacklistKeys, savedLaunchParams } from './launch'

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
  /** Reasoning effort chosen in settings; null = the model's default. */
  effort?: () => string | null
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

interface PreparedRun {
  prompt: string
  params: LaunchParams
  changes: LaunchChange[]
}

/**
 * One search at a time. Stage 5: a manual run starts from the "Search parameters" dialog. The draft is validated
 * into one snapshot; the prompt, the brief, the local checks and the run record all come from it. A scheduled
 * run uses the saved settings (plan 5.5). Codex → validation (+1 repair) → company rules → SQLite.
 */
export class SearchService {
  private controller: AbortController | null = null
  /** The latest previewed snapshot; only this one can be confirmed. */
  private preview_: (PreparedRun & { id: string; createdAt: Date; lastRunId: number | null }) | null = null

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

  /** The saved parameters (what the dialog opens with, and what a scheduled run uses). */
  savedParams(): LaunchParams {
    return savedLaunchParams(this.deps.db, {
      model: this.deps.model(),
      effort: this.deps.effort?.() ?? null,
      language: this.deps.language?.() ?? 'en'
    })
  }

  launchState(): LaunchState {
    const saved = this.savedParams()
    return { saved, initial: initialDraft(saved), fingerprint: launchFingerprint(saved) }
  }

  /**
   * Throws a user-facing error if a search cannot start now. Plan 4.7: a saved, non-empty resume is required
   * (wishes alone are not enough). Checked here too, not only by the disabled button, so neither a direct IPC call
   * nor an outdated window can skip it. Leaving the resume out of one run in the dialog is still allowed.
   */
  private async checkReady(options: { ignoreBusy?: boolean } = {}): Promise<void> {
    const { adapter, db } = this.deps
    if (this.controller && !options.ignoreBusy) throw appError('searchBusy')
    if (!db.getResume()?.text.trim()) throw appError('needResume')
    if (adapter.name === 'codex' && !(await this.deps.canUse())) throw appError('signInFirst')
  }

  /** The parameters themselves must allow a search: a resume or wishes, and at least one country. */
  private static checkParams(params: LaunchParams): void {
    if (!(params.resume?.include && params.resume.text.trim()) && !params.wishes.trim())
      throw appError('needResumeOrWishes')
    if (params.countries.length === 0) throw appError('needCountry')
  }

  private promptFor(params: LaunchParams): string {
    return buildSearchPrompt(launchRequest(params, this.now().toISOString(), this.deps.timezone ?? 'Asia/Yerevan'))
  }

  /** The prompt a search would send with the saved settings (scheduled runs, the preview script). */
  buildPrompt(): string {
    return this.promptFor(this.savedParams())
  }

  /**
   * Validates the dialog's draft into the run's snapshot and builds the prompt from it. Nothing is sent and
   * nothing is saved. `fingerprint` (from launchState) tells whether the saved settings changed meanwhile:
   * that is reported, and the draft is not replaced by them.
   */
  async preview(draft?: unknown, fingerprint?: string): Promise<LaunchPreview> {
    await this.checkReady()
    const saved = this.savedParams()
    // No draft: the saved settings as they are.
    const params = normalizeLaunchParams(draft ?? saved, saved)
    SearchService.checkParams(params)
    const prompt = this.promptFor(params)
    const createdAt = this.now()
    const id = randomUUID()
    this.preview_ = {
      id,
      prompt,
      params,
      changes: launchChanges(saved, params),
      createdAt,
      lastRunId: this.deps.db.lastRunId()
    }
    return {
      id,
      params,
      prompt,
      schemaChars: JSON.stringify(searchResultJsonSchema()).length,
      model: params.model,
      createdAt: createdAt.toISOString(),
      savedChanged: fingerprint !== undefined && fingerprint !== launchFingerprint(saved)
    }
  }

  /**
   * The confirmed snapshot; refuses an unknown or old one, or one made before another run (the stored roles it
   * lists are no longer complete). Changes to the saved settings do not outdate it: the user confirmed this draft.
   */
  private takePreview(previewId: string): PreparedRun {
    const p = this.preview_
    if (!p || p.id !== previewId) throw appError('promptExpired')
    this.preview_ = null
    const stale =
      this.now().getTime() - p.createdAt.getTime() > PREVIEW_TTL_MS || this.deps.db.lastRunId() !== p.lastRunId
    if (stale) throw appError('promptExpired')
    return p
  }

  /**
   * Runs a search. A manual run sends exactly the confirmed snapshot and prompt (previewId); a scheduled run
   * uses the saved settings.
   */
  async run(onProgress: ProgressFn, trigger: RunTrigger = 'manual', previewId?: string): Promise<RunSummary> {
    const { db, adapter } = this.deps
    if (this.controller) throw appError('searchBusy')
    // Claim the "running" slot and the app-wide ChatGPT gate synchronously, before any await.
    const release = this.deps.gate?.claim('search', trigger === 'schedule' ? 'schedule' : 'manual') ?? (() => {})
    const controller = new AbortController()
    this.controller = controller
    let prepared: PreparedRun
    try {
      await this.checkReady({ ignoreBusy: true })
      if (previewId) prepared = this.takePreview(previewId)
      else {
        const params = this.savedParams()
        SearchService.checkParams(params)
        prepared = { params, prompt: this.promptFor(params), changes: [] }
      }
    } catch (e) {
      this.controller = null
      release()
      throw e
    }
    const { prompt, params } = prepared

    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const runId = db.startRun(adapter.name, params.model ?? this.deps.model(), trigger, this.now(), prompt)
    db.recordDirection(runId, params, prepared.changes, this.now())
    this.deps.onStarted?.(runId, trigger)
    let rawOutput: string | null = null

    try {
      const schema = searchResultJsonSchema()
      // The search itself researches the web; offline tasks (e.g. building preferences) use web: 'off'.
      const session = adapter.startSession(
        params.model || params.effort ? { web: 'live', model: params.model, effort: params.effort } : { web: 'live' }
      )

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

      // App rule: a company on this run's blacklist ("rejected"/"excluded" not lifted for the run, or excluded for
      // the run) is never stored as a job, whatever the model said. The snapshot decides, not the saved list.
      const rejected: RejectedCandidate[] = [...outcome.result.rejected]
      const droppedFindings = new Map<string, JobFinding>()
      const countries = params.criteria.hard.excludedCompanyCountries
      const blacklist = runBlacklistKeys(params)
      let stored = 0
      let newJobs = 0
      for (const job of outcome.result.jobs) {
        const listed = blacklist.get(companyKey(job.company))
        if (listed) {
          const status = isBlacklisted(listed.status) ? listed.status : 'excluded for this run'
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
        // Plan 5.1: the job limit counts matching, verified, NEW jobs that passed the app's own rules. Once it is
        // reached the run is complete: further new jobs are not stored as found but kept in Dropped jobs (they can
        // be added from there). A job found again (already stored) does not count and is still updated.
        if (newJobs >= params.maxJobs && !db.isStoredJob(job)) {
          const candidate: RejectedCandidate = {
            company: job.company,
            title: job.title,
            url: job.url,
            summary: job.summary,
            locations: job.locations.map((l) => l.text),
            techStack: job.techStack,
            reason: 'over_limit',
            details: `Dropped by the app: the job limit of this run (${params.maxJobs}) was already reached`
          }
          rejected.push(candidate)
          droppedFindings.set(droppedKey(candidate), job)
          continue
        }
        if (db.upsertJob(runId, job, adapter.name === 'fake').change === 'new') newJobs++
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
