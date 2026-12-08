import { appError, errorMessage, parseErrorMessage } from '../../shared/errors'
import {
  BASIC_FIELDS,
  FILL_CONCURRENCY,
  FILL_MAX_COMPANIES,
  companyInfoJsonSchema,
  missingBasicFields,
  stackKey,
  type BasicField,
  type BasicValues,
  type FillItem,
  type FillSnapshot,
  type FillPlan,
  type FillRunState
} from '../../shared/search/company-info'
import type { Language, AiProvider } from '../../shared/types'
import type { AppDb } from '../db'
import type { AiGate } from '../ai-gate'
import type { ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildCompanyInfoPrompt, buildCompanyInfoRepairPrompt } from './prompt'
import { parseCompanyInfoOutput } from './validate'

const DEFAULT_TIMEOUT_MS = 4 * 60_000
/** Errors after which the next companies would fail the same way: the run stops. */
const STOP_RUN = new Set(['usageLimit', 'notLoggedIn', 'signInFirst', 'claudeUnavailable'])

export interface CompanyInfoServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of an account (default: the one selected in the menu). */
  canUse: (provider?: AiProvider) => Promise<boolean>
  language?: () => Language
  /** Limit for one company (search, pages and the answer). */
  timeoutMs?: number
  now?: () => Date
  /** The run state changed: windows update the progress. */
  onState?: (state: FillRunState) => void
  /** A company card was saved. */
  onCompanyChanged?: () => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

const IDLE: FillRunState = {
  running: false,
  updateExisting: false,
  model: null,
  effort: null,
  startedAt: null,
  finishedAt: null,
  items: []
}

/**
 * Fills the basic information of selected companies (Stage 3.6), on the user's request only. A short web lookup
 * per company, with the model and effort the user chose, at most FILL_CONCURRENCY at a time. Each company is
 * validated and saved on its own: an error, a cancel or a usage limit keeps what was already saved. By default
 * only empty fields are filled, and companies that already have every basic field are skipped without a model
 * call. With `updateExisting` every selected company is researched, and basic fields and stack are replaced by
 * valid new values; an empty answer keeps what is there, and a field the user changed during the lookup is kept.
 */
export class CompanyInfoService {
  private state: FillRunState = IDLE
  private controller: AbortController | null = null

  constructor(private readonly deps: CompanyInfoServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  get busy(): boolean {
    return this.state.running
  }

  current(): FillRunState {
    return this.state
  }

  /** Which of these companies would be researched and which skipped. No model call. */
  plan(ids: number[], updateExisting = false): FillPlan {
    const plan: FillPlan = { updateExisting, targets: [], skipped: [] }
    for (const id of [...new Set(ids)]) {
      const c = this.deps.db.getCompany(id)
      if (!c) continue
      const missing = missingBasicFields(c)
      if (missing.length === 0 && !updateExisting) plan.skipped.push({ id, name: c.name })
      else plan.targets.push({ id, name: c.name, missing })
    }
    return plan
  }

  cancel(): void {
    this.controller?.abort('cancelled')
  }

  private set(change: Partial<FillRunState>): void {
    this.state = { ...this.state, ...change }
    this.deps.onState?.(this.state)
  }

  private setItem(id: number, change: Partial<FillItem>): void {
    this.set({ items: this.state.items.map((i) => (i.id === id ? { ...i, ...change } : i)) })
  }

  /**
   * Runs the fill. Returns the final state; all companies skipped = no model call. Throws only before the run
   * starts (busy, too many companies, not signed in).
   */
  async fill(
    ids: number[],
    choice: { model: string | null; effort: string | null; provider?: AiProvider },
    updateExisting = false
  ): Promise<FillRunState> {
    const { adapter } = this.deps
    if (this.state.running) throw appError('companyInfoBusy')
    const plan = this.plan(ids, updateExisting)
    if (plan.targets.length > FILL_MAX_COMPANIES) throw appError('badId', `at most ${FILL_MAX_COMPANIES}`)
    const started = this.now().toISOString()
    const skipped: FillItem[] = plan.skipped.map((s) => ({ ...s, state: 'skipped', missing: [], message: null }))
    if (plan.targets.length === 0) {
      this.set({ ...choice, updateExisting, running: false, startedAt: started, finishedAt: started, items: skipped })
      return this.state
    }
    // Claimed before the first await, so nothing else can start a ChatGPT request meanwhile.
    const release = this.deps.gate?.claim('company_info') ?? (() => {})
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse(choice.provider))) throw appError('signInFirst')
      if (this.state.running) throw appError('companyInfoBusy')
    } catch (e) {
      release()
      throw e
    }

    const controller = new AbortController()
    this.controller = controller
    this.set({
      ...choice,
      updateExisting,
      running: true,
      startedAt: started,
      finishedAt: null,
      items: [...plan.targets.map((t) => ({ ...t, state: 'queued' as const, message: null })), ...skipped]
    })

    const queue = [...plan.targets]
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        if (controller.signal.aborted) break
        await this.fillOne(next, choice, controller, updateExisting)
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(FILL_CONCURRENCY, queue.length) }, worker))
    } finally {
      // Companies not reached keep their cards as they were.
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
    target: { id: number; name: string; missing: BasicField[] },
    choice: { model: string | null; effort: string | null; provider?: AiProvider },
    run: AbortController,
    updateExisting: boolean
  ): Promise<void> {
    const { db, adapter } = this.deps
    // Read again: the card may have changed since the plan (typed in by the user, or filled by another run).
    const company = db.getCompany(target.id)
    if (!company) return this.setItem(target.id, { state: 'error', message: errorMessage('notFound') })
    const missing = missingBasicFields(company)
    if (missing.length === 0 && !updateExisting) return this.setItem(target.id, { state: 'skipped', message: null })
    // What the card holds now; in update mode only fields still holding it when saving are replaced.
    const snapshot: FillSnapshot = {
      values: Object.fromEntries(BASIC_FIELDS.map((f) => [f, company[f]])) as BasicValues,
      stack: stackKey(company.facts.stack)
    }

    this.setItem(target.id, { state: 'running', missing })
    const controller = new AbortController()
    const onAbort = () => controller.abort(run.signal.reason)
    run.signal.addEventListener('abort', onAbort)
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      const known: Partial<Record<BasicField, string>> = {}
      for (const f of BASIC_FIELDS) if (company[f]) known[f] = company[f]!
      const session = adapter.startSession({
        web: 'live',
        model: choice.model,
        effort: choice.effort,
        provider: choice.provider
      })
      const schema = companyInfoJsonSchema()
      const prompt = buildCompanyInfoPrompt(
        {
          name: company.name,
          known,
          missing,
          update: updateExisting,
          ...(company.facts.identity
            ? {
                chosenIdentity: {
                  name: company.facts.identity.name,
                  website: company.facts.identity.website,
                  note: company.facts.identity.note
                }
              }
            : {})
        },
        this.deps.language?.() ?? 'en'
      )
      const noop = () => {}
      let outcome = parseCompanyInfoOutput(await session.ask(prompt, schema, controller.signal, noop))
      if (!outcome.ok)
        outcome = parseCompanyInfoOutput(
          await session.ask(buildCompanyInfoRepairPrompt(outcome.errors), schema, controller.signal, noop)
        )
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      const saved = db.applyCompanyBasicInfo(
        target.id,
        outcome.answer,
        choice.model,
        this.now(),
        updateExisting ? snapshot : null
      )
      this.setItem(target.id, { state: saved.outcome, message: saved.message || null, kept: saved.kept })
      this.deps.onCompanyChanged?.()
    } catch (error) {
      const reason = controller.signal.reason
      // Cancelled by the user, or the run stopped because another company hit the usage limit: no error is stored.
      if (reason === 'cancelled' || reason === 'stopped')
        return this.setItem(target.id, { state: 'cancelled', message: null })
      const message =
        reason === 'timeout'
          ? errorMessage('timeout')
          : (() => {
              const m = userMessage(error)
              return m.startsWith('E:') ? m : errorMessage('noAnswer', m)
            })()
      db.recordCompanyFillError(target.id, message, choice.model, this.now())
      this.setItem(target.id, { state: 'error', message })
      this.deps.onCompanyChanged?.()
      const code = parseErrorMessage(message)?.code
      if (code && STOP_RUN.has(code)) run.abort('stopped')
    } finally {
      clearTimeout(timer)
      run.signal.removeEventListener('abort', onAbort)
    }
  }
}
