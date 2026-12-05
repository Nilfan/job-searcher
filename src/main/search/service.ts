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
  MAX_PROMPT_CHARS,
  type LaunchChange,
  type LaunchParams,
  type LaunchPreview,
  type LaunchState
} from '../../shared/search/launch'
import { randomUUID } from 'node:crypto'
import type { AiProvider, Language, RunSummary, RunTrigger, StopReason } from '../../shared/types'
import { classifyError } from '../codex-chat'
import { companyKey, type AppDb } from '../db'
import { confirmedCountryTie, countryTieReason } from './country-rule'
import type { AiGate } from '../ai-gate'
import type { ProgressFn, ResearchAdapter } from './adapters'
import {
  DEFAULT_MAX_BATCHES,
  buildNextBatchPrompt,
  buildRepairPrompt,
  buildSearchPrompt,
  preferenceRefs
} from './prompt'
import { assessFinding, violatedRule } from './assess'
import { runPlan } from './plan'
import { findingValidity, isExampleOnly } from './validity'
import { launchFingerprint, launchRequest, normalizeLaunchParams, runBlacklistKeys, savedLaunchParams } from './launch'

const DEFAULT_TIMEOUT_MS = 30 * 60_000
/** A previewed prompt must be confirmed within this time. */
const PREVIEW_TTL_MS = 30 * 60_000
/** Stage 6: repair asks of one run, at most (one per batch). */
const MAX_REPAIRS = 2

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
  /** Sign-in check of an account (default: the one selected in the menu); the fake adapter does not need it. */
  canUse: (provider?: AiProvider) => Promise<boolean>
  /** Plan 8.2: the account selected in the menu; a run may choose another one in its parameters. */
  provider?: () => AiProvider
  /** UI language; the model writes free-text fields in it. */
  language?: () => Language
  /** Whole run, all batches together. */
  timeoutMs?: number
  /** Stage 6: research batches of one run, at most. */
  maxBatches?: number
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
      provider: this.deps.provider?.() ?? 'openai',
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
  private async checkReady(options: { ignoreBusy?: boolean; provider?: AiProvider } = {}): Promise<void> {
    const { adapter, db } = this.deps
    if (this.controller && !options.ignoreBusy) throw appError('searchBusy')
    if (!db.getResume()?.text.trim()) throw appError('needResume')
    if (adapter.name !== 'fake' && !(await this.deps.canUse(options.provider))) throw appError('signInFirst')
  }

  /** The parameters themselves must allow a search: a non-empty resume text and at least one country. */
  private static checkParams(params: LaunchParams): void {
    // Plan 7.11: the resume text of the snapshot itself must not be empty (a saved resume is not enough).
    if (!params.resume?.text.trim()) throw appError(params.resume ? 'resumeEmpty' : 'needResume')
    // Plan 9.1: a chosen summary must have text; the full text is never put in its place.
    if (params.resume.variant === 'summary' && !params.resume.summary?.text.trim()) throw appError('summaryEmpty')
    if (params.countries.length === 0) throw appError('needCountry')
  }

  private maxBatches(): number {
    return Math.max(1, this.deps.maxBatches ?? DEFAULT_MAX_BATCHES)
  }

  private promptFor(params: LaunchParams): string {
    return buildSearchPrompt(
      launchRequest(params, this.now().toISOString(), this.deps.timezone ?? 'Asia/Yerevan', this.maxBatches())
    )
  }

  /** Stage 6: a prompt that does not fit is refused before it is sent; nothing is cut silently. */
  private checkPromptSize(prompt: string): void {
    if (prompt.length > MAX_PROMPT_CHARS) throw appError('promptTooLong', `${prompt.length}/${MAX_PROMPT_CHARS}`)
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
    const saved = this.savedParams()
    // No draft: the saved settings as they are.
    const params = normalizeLaunchParams(draft ?? saved, saved)
    // Plan 8.2: the account the run chose must be ready (checked again when it starts).
    await this.checkReady({ provider: params.provider })
    SearchService.checkParams(params)
    const prompt = this.promptFor(params)
    this.checkPromptSize(prompt)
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
   *
   * Stage 6: the run is a series of small batches in one Codex thread. After every valid answer the batch is
   * saved (jobs, dropped candidates, the batch record) before the next model call. The count of accepted new jobs
   * spans the whole run; at the limit no further batch is asked. The run also stops when the model reports that
   * nothing more can be found, after the batch budget, on cancel, timeout or error. What earlier batches saved
   * always stays: such a run is shown as partial, never as an empty failure.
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
      if (previewId) {
        prepared = this.takePreview(previewId)
        await this.checkReady({ ignoreBusy: true, provider: prepared.params.provider })
        // Checked again at the start (plan 7.11), not only when the preview was made.
        SearchService.checkParams(prepared.params)
      } else {
        const params = this.savedParams()
        await this.checkReady({ ignoreBusy: true, provider: params.provider })
        SearchService.checkParams(params)
        prepared = { params, prompt: this.promptFor(params), changes: [] }
        this.checkPromptSize(prepared.prompt)
      }
    } catch (e) {
      this.controller = null
      release()
      throw e
    }
    const { prompt, params } = prepared
    const maxBatches = this.maxBatches()
    const d = params.direction
    /** Plan 8.1: the direction batch 1 is asked to search first, as short text; "" = the model chooses. */
    const runDirection =
      d.mode === 'custom'
        ? d.text.trim()
        : d.mode === 'choose'
          ? d.picked
              .map((i) => d.options[i]?.title)
              .filter(Boolean)
              .join('; ')
          : ''

    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    // Plan 8.2: the run record names the account it ran on.
    const runId = db.startRun(
      adapter.name === 'fake' ? 'fake' : params.provider === 'claude' ? 'claude' : 'codex',
      // The run's own model; null = the default of its account.
      params.model,
      trigger,
      this.now(),
      prompt
    )
    const directionId = db.recordDirection(runId, params, prepared.changes, this.now())
    const plan = runPlan(params, maxBatches)
    db.setRunPlan(directionId, plan)
    this.deps.onStarted?.(runId, trigger)
    onProgress('plan', plan.free ? 'free|' : plan.automatic ? '' : plan.directions.join('; '))

    // Totals of the whole run.
    const rejectedAll: RejectedCandidate[] = []
    const queries: string[] = []
    const notes: string[] = []
    const accepted: { company: string; title: string; url: string }[] = []
    const directionsDone: { text: string; path: string; outcome: string }[] = []
    let newJobs = 0
    let candidates = 0
    let repairs = 0
    let lastRaw: string | null = null
    let next = ''
    let stopReason: StopReason = 'budget'
    let failure: string | null = null

    // App rules, applied to every reported job of every batch. A company on this run's blacklist ("rejected" /
    // "excluded" not lifted for the run, or excluded for the run) is never stored as a job, whatever the model
    // said; the snapshot decides, not the saved list. A confirmed tie to an excluded country drops the job
    // (Stage 3.8). Plan 5.1/6.2: the limit counts matching, verified NEW jobs across all batches; a job found
    // again does not count and is still updated; over the limit, a new job goes to Dropped jobs.
    const countries = params.criteria.hard.excludedCompanyCountries
    const blacklist = runBlacklistKeys(params)
    // Stage 8: the ids the prompt gave to preferences and areas, to resolve what the assessment cites.
    const refs = preferenceRefs(launchRequest(params, this.now().toISOString(), 'UTC', maxBatches))
    const dropped = (job: JobFinding, reason: RejectedCandidate['reason'], details: string): RejectedCandidate => ({
      company: job.company,
      title: job.title,
      url: job.url,
      summary: job.summary,
      locations: job.locations.map((l) => l.text),
      techStack: job.techStack,
      reason,
      details
    })
    let acceptedInBatch = 0
    // Stage 7: closed jobs and jobs outside every candidate country are kept as examples, outside the limit.
    const examples: { company: string; title: string; url: string }[] = []
    let examplesInBatch = 0
    const decide = (job: JobFinding, stored: boolean): 'store' | 'example' | RejectedCandidate => {
      const listed = blacklist.get(companyKey(job.company))
      if (listed) {
        const status = isBlacklisted(listed.status) ? listed.status : 'excluded for this run'
        return dropped(job, 'company_on_list', `Dropped by the app: company is on the list with status "${status}"`)
      }
      const tie = confirmedCountryTie(job, countries)
      if (tie) return dropped(job, 'company_country', `Dropped by the app: ${countryTieReason(tie)}`)
      // Stage 8: a violated hard rule is not made up for by interest or similarity.
      const rule = violatedRule(job)
      if (rule)
        return dropped(job, 'hard_rule', `Dropped by the app: breaks the hard rule "${rule.rule}": ${rule.reason}`)
      if (isExampleOnly(findingValidity(job))) {
        if (!stored) {
          examplesInBatch++
          examples.push({ company: job.company, title: job.title, url: job.url })
        }
        return 'example'
      }
      if (!stored && newJobs + acceptedInBatch >= params.maxJobs)
        return dropped(
          job,
          'over_limit',
          `Dropped by the app: the job limit of this run (${params.maxJobs}) was already reached`
        )
      if (!stored) {
        acceptedInBatch++
        accepted.push({ company: job.company, title: job.title, url: job.url })
      }
      return 'store'
    }

    try {
      const schema = searchResultJsonSchema()
      // The search itself researches the web; offline tasks (e.g. building preferences) use web: 'off'.
      // Plan 8.2: on the account of this run; a menu switch during the run does not move it.
      const session = adapter.startSession(
        params.model || params.effort
          ? { web: 'live', model: params.model, effort: params.effort, provider: params.provider }
          : { web: 'live', provider: params.provider }
      )

      for (let n = 1; ; n++) {
        if (newJobs >= params.maxJobs) {
          stopReason = 'limit'
          break
        }
        if (n > maxBatches) {
          stopReason = 'budget'
          break
        }
        const batchPrompt =
          n === 1
            ? prompt
            : buildNextBatchPrompt({
                n,
                maxBatches,
                remaining: params.maxJobs - newJobs,
                maxJobs: params.maxJobs,
                accepted: [...accepted, ...examples],
                directions: directionsDone,
                next,
                now: this.now().toISOString()
              })
        const stepId = db.startBatch(runId, directionId, this.now())
        onProgress('batch', `${n}/${maxBatches}`)
        // Plan 8.1: what this batch is actually asked to check — the run's direction (batch 1), the step the last
        // batch suggested (later batches), or nothing: then the model chooses. Never a planned idea shown as done.
        const focus = n === 1 ? runDirection : next.trim()
        onProgress('focus', focus ? `${n === 1 ? 'direction' : 'next'}|${focus}` : 'auto|')
        let outcome: ParseOutcome
        try {
          if (n === 1) onProgress('sent')
          lastRaw = await session.ask(batchPrompt, schema, controller.signal, onProgress)
          outcome = parseSearchOutput(lastRaw)
          // At most one repair per batch and MAX_REPAIRS per run; a failed call is not retried.
          if (!outcome.ok && repairs < MAX_REPAIRS) {
            repairs++
            onProgress('repair', String(outcome.errors.length))
            lastRaw = await session.ask(buildRepairPrompt(outcome.errors), schema, controller.signal, onProgress)
            outcome = parseSearchOutput(lastRaw)
          }
        } catch (error) {
          const reason = controller.signal.reason
          const cancelled = reason === 'cancelled'
          db.failBatch(stepId, cancelled ? 'cancelled' : 'failed', String(reason ?? userMessage(error)), this.now())
          throw error
        }
        if (!outcome.ok) {
          failure = errorMessage('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
          db.failBatch(stepId, 'failed', failure, this.now())
          stopReason = 'error'
          break
        }

        const result = outcome.result
        acceptedInBatch = 0
        examplesInBatch = 0
        let saved: ReturnType<AppDb['saveBatch']>
        try {
          saved = db.saveBatch(
            runId,
            stepId,
            {
              result,
              isDemo: adapter.name === 'fake',
              decide,
              prompt: n === 1 ? null : batchPrompt,
              assess: (job) => assessFinding(job, refs, runId, this.now().toISOString()),
              watchBlocked: (name) => blacklist.has(companyKey(name))
            },
            this.now()
          )
        } catch (error) {
          // The batch's transaction rolled back: nothing of it is stored, earlier batches stay.
          accepted.splice(accepted.length - acceptedInBatch)
          examples.splice(examples.length - examplesInBatch)
          db.failBatch(stepId, 'failed', error instanceof Error ? error.message : String(error), this.now())
          throw error
        }
        newJobs += saved.accepted
        candidates += result.jobs.length + result.rejected.length
        rejectedAll.push(...saved.rejected)
        queries.push(...result.queries)
        if (result.notes.trim()) notes.push(result.notes.trim())
        directionsDone.push(...result.batch.directions.map((d) => ({ text: d.text, path: d.path, outcome: d.outcome })))
        next = result.batch.next
        onProgress('candidates', String(candidates))
        onProgress('accepted', `${newJobs}/${params.maxJobs}`)
        if (!result.batch.moreToSearch) {
          stopReason = newJobs >= params.maxJobs ? 'limit' : 'exhausted'
          break
        }
      }

      onProgress('stop', stopReason)
      onProgress('done', String(db.getRun(runId)?.jobs.length ?? 0))
      db.finishRun(
        runId,
        {
          status: failure ? 'failed' : 'completed',
          error: failure,
          notes: notes.join('\n\n') || null,
          queries: [...new Set(queries)],
          rejected: rejectedAll,
          rawOutput: lastRaw,
          stopReason
        },
        this.now()
      )
    } catch (error) {
      const reason = controller.signal.reason
      stopReason = reason === 'cancelled' ? 'cancelled' : reason === 'timeout' ? 'timeout' : 'error'
      onProgress('stop', stopReason)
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
          // Batches saved before the error stay: their notes, queries and dropped candidates too.
          notes: notes.join('\n\n') || null,
          queries: [...new Set(queries)],
          rejected: rejectedAll,
          rawOutput: lastRaw,
          stopReason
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
