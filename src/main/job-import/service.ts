import { geographyName } from '../../shared/search/countries'
import { appError, errorMessage } from '../../shared/errors'
import {
  checkJobUrl,
  jobImportJsonSchema,
  jobListTab,
  type JobImportCheck,
  type JobImportIssue,
  type JobImportResult,
  type JobImportRunning
} from '../../shared/search/job-import'
import type { JobAssessment } from '../../shared/search/assessment'
import type { JobFinding } from '../../shared/search/result'
import { isBlacklisted } from '../../shared/search/request'
import type { AiProvider, Language } from '../../shared/types'
import type { AiGate } from '../ai-gate'
import type { AppDb } from '../db'
import { assessFinding } from '../search/assess'
import type { ResearchAdapter } from '../search/adapters'
import { confirmedCountryTie, countryTieReason } from '../search/country-rule'
import { launchRequest, savedLaunchParams } from '../search/launch'
import { preferenceRefs } from '../search/prompt'
import { userMessage } from '../search/service'
import { buildJobImportApiPrompt, buildJobImportPrompt, buildJobImportRepairPrompt } from './prompt'
import { officialRoute, readOfficialSource, type SourceRead } from './sources'
import { parseJobImportOutput } from './validate'

const DEFAULT_TIMEOUT_MS = 10 * 60_000

export interface JobImportChoice {
  provider: AiProvider
  model: string | null
  effort: string | null
}

export interface JobImportServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of an account (throws its own reason for Claude). */
  canUse: (provider?: AiProvider) => Promise<boolean>
  language?: () => Language
  timezone?: string
  timeoutMs?: number
  now?: () => Date
  /** Demo mode: saved jobs are marked as demo data. */
  isDemo?: boolean
  /** A job was added or updated: windows reload jobs and companies. */
  onChanged?: () => void
  /** One AI request at a time across the app. */
  gate?: AiGate
  /** Plan 4.8 addendum: HTTP for the official ATS APIs (replaceable in tests). */
  fetch?: typeof fetch
  /** An import started (its link) or ended (null): the badge shows it in every window. */
  onState?: (running: JobImportRunning | null) => void
  /** A background import (start()) ended: its result, or the raw user-facing error. */
  onFinished?: (url: string, outcome: { result: JobImportResult } | { error: string }) => void
}

/** The URL as main accepts it, or E:badJobUrl|<problem>: the page's own check is never trusted alone. */
export function acceptJobUrl(raw: unknown): string {
  const checked = checkJobUrl(typeof raw === 'string' ? raw : '')
  if (!checked.ok) throw appError('badJobUrl', checked.problem)
  return checked.url
}

/** What the user must see about an added job; nothing here changes the job, the rules or the blacklist. */
function issuesOf(
  finding: JobFinding,
  assessment: JobAssessment,
  companyStatus: ReturnType<AppDb['companyStatus']>,
  excludedCountries: string[]
): JobImportIssue[] {
  const out: JobImportIssue[] = []
  for (const r of assessment.hardRules)
    if (r.status !== 'met')
      out.push({ kind: r.status === 'violated' ? 'rule_violated' : 'rule_unclear', detail: `${r.rule}: ${r.reason}` })
  const fits = (status: string) =>
    finding.countryFits
      .filter((c) => c.status === status)
      .map((c) => c.country)
      .join(', ')
  if (assessment.constraintNotes.includes('country_none'))
    out.push({ kind: 'country_none', detail: fits('not_eligible') })
  if (assessment.constraintNotes.includes('country_unclear'))
    out.push({ kind: 'country_unclear', detail: fits('unclear') })
  if (assessment.constraintNotes.includes('work_auth')) out.push({ kind: 'work_auth', detail: '' })
  if (companyStatus && isBlacklisted(companyStatus)) out.push({ kind: 'blacklisted', detail: companyStatus })
  const tie = confirmedCountryTie(finding, excludedCountries)
  if (tie) out.push({ kind: 'company_country', detail: countryTieReason(tie) })
  const live = finding.liveness
  if (live.status === 'closed') out.push({ kind: 'closed', detail: live.reason })
  else if (live.status !== 'open_confirmed') out.push({ kind: 'unconfirmed', detail: live.reason })
  return out
}

/**
 * Plan 4.8: adds ONE job by the link the user gave, on request only, with the account and model chosen in the
 * dialog. A web session opens that link, decides whether it is one concrete posting and, only then, returns its full
 * record, checked and assessed like a search result. Nothing else is searched or researched.
 *
 * Saved only after the answer is valid and shows the posting was read; "not a job", "unavailable", an error, a
 * timeout or a cancel save nothing. The same job (given link, official URL or ATS id) is updated instead of copied,
 * keeping the user's stars, note, statuses and dates. A mismatch with the rules or the blacklist is reported, never
 * hidden and never acted on (the blacklist is not changed).
 */
export class JobImportService {
  private running: AbortController | null = null
  private state: JobImportRunning | null = null

  constructor(private readonly deps: JobImportServiceDeps) {}

  get busy(): boolean {
    return this.running !== null
  }

  cancel(): void {
    this.running?.abort('cancelled')
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  /** Before the dialog runs anything: the link checked, the stored job it points to, what the profile lacks. */
  check(rawUrl: unknown): JobImportCheck {
    const url = acceptJobUrl(rawUrl)
    const { db } = this.deps
    const job = db.findJobByUrl(url)
    const missing: JobImportCheck['missing'] = []
    if (!db.getResume()?.text.trim()) missing.push('resume')
    if (db.getProfile().preferences.countries.length === 0) missing.push('countries')
    return {
      url,
      existing: job ? { id: job.id, title: job.title, company: job.company, tab: jobListTab(job) } : null,
      missing,
      officialRoute: officialRoute(url)
    }
  }

  /** The import running now (any window shows it in the notification badge), or null. */
  get current(): JobImportRunning | null {
    return this.state
  }

  /**
   * Plan 4.8 addendum: accepts an import and runs it in the background; resolves as soon as the task is accepted, so
   * the dialog can close. Everything that would keep it from starting is checked first and thrown here: the link, a
   * running AI task, a missing resume or country, an account that is not ready. The result (or error) goes to
   * `onFinished`; closing the dialog does not cancel it, only Stop does.
   */
  async start(rawUrl: unknown, choice: JobImportChoice): Promise<{ url: string }> {
    const url = acceptJobUrl(rawUrl)
    this.checkReady()
    if (this.deps.gate?.busy) throw appError('aiBusy')
    if (this.deps.adapter.name !== 'fake' && !(await this.deps.canUse(choice.provider))) throw appError('signInFirst')
    const run = this.add(url, choice)
    // add() claims the task synchronously; not claimed = refused (e.g. another task started meanwhile).
    if (this.state?.url !== url) {
      await run
      throw appError('aiBusy')
    }
    run.then(
      (result) => this.deps.onFinished?.(url, { result }),
      (error: unknown) => this.deps.onFinished?.(url, { error: error instanceof Error ? error.message : String(error) })
    )
    return { url }
  }

  /** Busy, resume, countries: the same checks for start() and add(). Returns the candidate countries' names. */
  private checkReady(): string[] {
    const { db } = this.deps
    if (this.running) throw appError('aiBusy')
    if (!db.getResume()?.text.trim()) throw appError('needResume')
    // The names the prompt lists (codes → English names): the answer has one country fit per name, in order.
    const countries = db.getProfile().preferences.countries.map(geographyName)
    if (countries.length === 0) throw appError('needCountry')
    return countries
  }

  /** Runs one import to its end: the result, or a user-facing error. Saves nothing unless a posting is confirmed. */
  async add(rawUrl: unknown, choice: JobImportChoice): Promise<JobImportResult> {
    const { db, adapter } = this.deps
    const url = acceptJobUrl(rawUrl)
    const countries = this.checkReady()

    // Claimed before any await, so a second click cannot start a parallel request.
    const release = this.deps.gate?.claim('job_import') ?? (() => {})
    const controller = new AbortController()
    this.running = controller
    this.state = { url, startedAt: this.now().toISOString() }
    this.deps.onState?.(this.state)
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse(choice.provider))) throw appError('signInFirst')
      const now = this.now().toISOString()
      const language = this.deps.language?.() ?? 'en'
      // The saved profile, as a search with the saved settings would send it: full resume, switched-on preferences
      // and interest areas. No direction, no company list, no stored jobs: nothing to discover.
      const request = launchRequest(
        savedLaunchParams(db, { provider: choice.provider, model: choice.model, effort: choice.effort, language }),
        now,
        this.deps.timezone ?? 'Asia/Yerevan'
      )
      const prompt = buildJobImportPrompt(request, url, {
        now,
        timezone: this.deps.timezone ?? 'Asia/Yerevan',
        language
      })
      const schema = jobImportJsonSchema()
      const session = adapter.startSession({
        web: 'live',
        model: choice.model,
        effort: choice.effort,
        provider: choice.provider
      })
      const noop = () => {}
      /** One ask and at most one repair; a still invalid answer fails the import. */
      const askChecked = async (text: string, fetched: SourceRead | null) => {
        let outcome = parseJobImportOutput(
          await session.ask(text, schema, controller.signal, noop),
          countries,
          url,
          fetched
        )
        if (!outcome.ok)
          outcome = parseJobImportOutput(
            await session.ask(buildJobImportRepairPrompt(outcome.errors), schema, controller.signal, noop),
            countries,
            url,
            fetched
          )
        if (!outcome.ok)
          throw appError(
            outcome.kind === 'evidence' ? 'importUnconfirmed' : 'schemaFailedTwice',
            outcome.errors.slice(0, 5).join('; ')
          )
        return outcome.answer
      }
      let answer = await askChecked(prompt, null)

      // Plan 4.8 addendum: the page could not be read. For a supported ATS the app reads the same posting through
      // the official API (this one posting only) and gives the model its text, within the same task: the same
      // account, model, time limit and Stop.
      let fetched: SourceRead | null = null
      let sourceFailure: Extract<JobImportResult, { status: 'not_a_job' | 'unavailable' }>['source'] = null
      if (answer.outcome === 'unavailable') {
        const read = await readOfficialSource(url, {
          fetch: this.deps.fetch ?? fetch,
          signal: controller.signal,
          now: () => this.now()
        })
        if (read?.ok) {
          fetched = read.read
          answer = await askChecked(buildJobImportApiPrompt(fetched, this.now().toISOString()), fetched)
        } else if (read) sourceFailure = { kind: read.kind, problem: read.problem, detail: read.detail }
      }
      if (controller.signal.aborted) throw new Error('aborted')
      if (answer.outcome !== 'job' || !answer.finding)
        return {
          status: answer.outcome === 'job' ? 'unavailable' : answer.outcome,
          reason: answer.reason,
          notes: answer.notes,
          source: sourceFailure
        }

      const companyStatus = db.companyStatus(answer.finding.company)
      const finding: JobFinding = { ...answer.finding, companyAlreadyKnown: companyStatus !== null }
      const at = this.now()
      const { jobId, change } = db.saveImportedJob(
        finding,
        {
          sourceUrl: url,
          officialUrl: finding.url,
          // Pages the model opened itself; the API address was requested by the app, not by the model.
          pagesRead: answer.pagesRead.filter((p) => checkJobUrl(p).ok && p !== fetched?.apiUrl).slice(0, 20),
          appSource: fetched
            ? { kind: fetched.kind, apiUrl: fetched.apiUrl, jobUrl: fetched.jobUrl, fetchedAt: fetched.fetchedAt }
            : null,
          provider: choice.provider,
          model: choice.model,
          effort: choice.effort,
          importedAt: at.toISOString()
        },
        this.deps.isDemo === true
      )
      // Stage 8, like a search: rule fit, confirmation, the model's interest, the cited preferences and areas.
      const assessment = assessFinding(finding, preferenceRefs(request), null, at.toISOString())
      db.saveJobAssessment(jobId, assessment)
      this.deps.onChanged?.()
      const job = db.getJob(jobId)!
      return {
        status: change === 'new' ? 'added' : 'updated',
        jobId,
        title: job.title,
        company: job.company,
        tab: jobListTab(job),
        issues: issuesOf(finding, assessment, companyStatus, request.criteria.hard.excludedCompanyCountries),
        notes: answer.notes,
        via: fetched ? fetched.kind : null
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
      this.state = null
      release()
      this.deps.onState?.(null)
    }
  }
}
