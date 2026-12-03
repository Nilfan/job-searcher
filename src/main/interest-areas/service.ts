import { appError, errorMessage } from '../../shared/errors'
import {
  interestAreaKey,
  type InterestAreaSuggestion,
  type InterestAreaSuggestResult,
  type InterestAreaSuggestState
} from '../../shared/search/interest-areas'
import type { Language } from '../../shared/types'
import type { AiGate } from '../ai-gate'
import type { AppDb } from '../db'
import type { ProgressFn, ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildAreaSuggestPrompt, buildAreaSuggestRepairPrompt, type AreaSuggestInput } from './prompt'
import { areaSuggestionJsonSchema, parseAreaSuggestions } from './validate'

const DEFAULT_TIMEOUT_MS = 5 * 60_000

export interface InterestAreaServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  canUse: () => Promise<boolean>
  language?: () => Language
  timeoutMs?: number
  now?: () => Date
  /** Suggestions or saved areas changed: windows reload both. */
  onChanged?: () => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

/**
 * "Suggest areas from my experience" (plan 4.2–4.3). On request only. Reads the stored resume, wishes and soft
 * search rules, asks the model in a session with web access off, checks the answer (one repair at most), and keeps
 * the suggestions in memory until the user picks or dismisses them. Nothing is saved or switched on by itself:
 * only picked suggestions become (switched-on) Generated areas. Errors and cancel never touch saved areas.
 */
export class InterestAreaService {
  private running: AbortController | null = null
  private pending: { suggestions: InterestAreaSuggestion[]; missing: string[]; at: string | null } = {
    suggestions: [],
    missing: [],
    at: null
  }

  constructor(private readonly deps: InterestAreaServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  state(): InterestAreaSuggestState {
    return { running: this.running !== null, ...this.pending, suggestions: [...this.pending.suggestions] }
  }

  cancel(): void {
    this.running?.abort('cancelled')
  }

  /** What the model may use; empty when the profile has nothing to ground a suggestion on. */
  private input(): AreaSuggestInput {
    const { db } = this.deps
    const criteria = db.getCriteria()
    return {
      resume: db.getResume()?.text ?? null,
      wishes: db.getProfile().preferences.wishes,
      preferredRoles: criteria.soft.preferredRoles,
      interestingDomains: criteria.soft.interestingDomains,
      excludedDomains: criteria.hard.excludedDomains
    }
  }

  async suggest(onProgress: ProgressFn = () => {}): Promise<InterestAreaSuggestResult> {
    const { db, adapter } = this.deps
    if (this.running) throw appError('aiBusy')
    const input = this.input()
    const empty =
      !input.resume?.trim() &&
      !input.wishes.trim() &&
      input.preferredRoles.length === 0 &&
      input.interestingDomains.length === 0
    // Nothing to ground a suggestion on: the model is not asked.
    if (empty) return { status: 'no_input' }

    const release = this.deps.gate?.claim('interest_areas') ?? (() => {})
    const controller = new AbortController()
    // Claimed before any await, so a second click cannot start a parallel request.
    this.running = controller
    this.deps.onChanged?.()
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      if (adapter.name === 'codex' && !(await this.deps.canUse())) throw appError('signInFirst')
      const existing = db.listInterestAreas().map((a) => a.name)
      const schema = areaSuggestionJsonSchema()
      const session = adapter.startSession({ web: 'off' })
      const prompt = buildAreaSuggestPrompt({ input, existing, language: this.deps.language?.() ?? 'en' })
      onProgress('sent')
      let raw = await session.ask(prompt, schema, controller.signal, onProgress)
      let outcome = parseAreaSuggestions(raw, input, existing)
      if (!outcome.ok) {
        onProgress('repair', String(outcome.errors.length))
        raw = await session.ask(buildAreaSuggestRepairPrompt(outcome.errors), schema, controller.signal, onProgress)
        outcome = parseAreaSuggestions(raw, input, existing)
      }
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      // Areas saved while the model worked are not offered again.
      const saved = new Set(db.listInterestAreas().map((a) => interestAreaKey(a.name)))
      const suggestions = outcome.suggestions.filter((s) => !saved.has(interestAreaKey(s.name)))
      this.pending = { suggestions, missing: outcome.missing, at: this.now().toISOString() }
      onProgress('done', String(suggestions.length))
      if (suggestions.length === 0 && outcome.repeats === 0) return { status: 'insufficient', missing: outcome.missing }
      return { status: 'suggested', count: suggestions.length, repeats: outcome.repeats }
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
      this.deps.onChanged?.()
    }
  }

  /**
   * Saves the suggestions the user ticked as Generated areas, switched on, with the suggestion kept unchanged.
   * `at` names the list the user saw: a newer or dismissed list is refused (E:areaSuggestionGone). A suggestion
   * whose name is already saved is skipped. Picked suggestions leave the waiting list; the others stay.
   */
  pick(at: string, indexes: number[]): { added: number; skipped: number } {
    if (this.pending.at === null || at !== this.pending.at) throw appError('areaSuggestionGone')
    const chosen = new Set(indexes.filter((i) => Number.isInteger(i) && i >= 0 && i < this.pending.suggestions.length))
    let added = 0
    let skipped = 0
    for (const i of [...chosen].sort((a, b) => a - b)) {
      const s = this.pending.suggestions[i]
      try {
        this.deps.db.addInterestArea({ name: s.name, description: '', examples: s.examples }, s, this.now())
        added++
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('E:interestAreaExists')) skipped++
        else throw e
      }
    }
    this.pending = {
      ...this.pending,
      suggestions: this.pending.suggestions.filter((_, i) => !chosen.has(i))
    }
    if (this.pending.suggestions.length === 0) this.pending = { suggestions: [], missing: [], at: null }
    this.deps.onChanged?.()
    return { added, skipped }
  }

  /** Forgets the waiting suggestions (the user dismissed them, or the data was cleared). Saved areas stay. */
  dismiss(): void {
    this.pending = { suggestions: [], missing: [], at: null }
    this.deps.onChanged?.()
  }
}
