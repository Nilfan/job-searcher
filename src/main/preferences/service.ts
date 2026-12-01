import { appError, errorMessage } from '../../shared/errors'
import { PROFILE_KINDS, type ProfileKind } from '../../shared/search/feedback'
import { PRELIMINARY_BELOW, preferenceJsonSchema, type StoredProfileContent } from '../../shared/search/preferences'
import type { Language, PreferenceBuildResult, PreferenceState } from '../../shared/types'
import type { AppDb } from '../db'
import type { ProgressFn, ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildPreferencePrompt, buildPreferenceRepairPrompt } from './prompt'
import { parsePreferenceOutput } from './validate'

const DEFAULT_TIMEOUT_MS = 10 * 60_000

export interface PreferenceServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Model chosen in settings, stored with the profile. */
  model: () => string | null
  canUse: () => Promise<boolean>
  language?: () => Language
  timeoutMs?: number
  now?: () => Date
  /** A build started or finished: windows refresh the profile state. */
  onChanged?: () => void
}

/**
 * Builds preference profiles on request only. Reads rated or noted records from the database, asks the model
 * in a session with web access switched off, validates the answer (one repair at most), and saves a new version
 * in one transaction. A failed, cancelled or timed-out build saves nothing: the previous version stays.
 */
export class PreferenceService {
  private building: { kind: ProfileKind; controller: AbortController } | null = null

  constructor(private readonly deps: PreferenceServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  get busy(): boolean {
    return this.building !== null
  }

  cancel(): void {
    this.building?.controller.abort('cancelled')
  }

  /** Both profiles, without calling the model: latest version, outdated or not, how many records are rated. */
  state(): PreferenceState[] {
    const { db } = this.deps
    return PROFILE_KINDS.map((kind) => {
      const profile = db.latestPreferenceProfile(kind)
      return {
        kind,
        profile,
        stale: profile !== null && profile.inputRevision !== db.feedbackRevision(kind),
        inputCount: db.preferenceInputCount(kind),
        building: this.building?.kind === kind
      }
    })
  }

  async build(kind: ProfileKind, onProgress: ProgressFn = () => {}): Promise<PreferenceBuildResult> {
    const { db, adapter } = this.deps
    if (this.building) throw appError('preferencesBusy')
    const controller = new AbortController()
    // Claimed before any await, so a second click cannot start a parallel build.
    this.building = { kind, controller }
    this.deps.onChanged?.()
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      // Records and their revision are read together; nothing is read from the web.
      const { records, revision, total } = db.preferenceInputs(kind)
      if (records.length === 0) return { status: 'no_input' }
      if (adapter.name === 'codex' && !(await this.deps.canUse())) throw appError('signInFirst')

      const preliminary = total < PRELIMINARY_BELOW
      const ids = new Set(records.map((r) => r.id))
      const schema = preferenceJsonSchema(kind)
      const session = adapter.startSession({ web: 'off' })
      const prompt = buildPreferencePrompt({ kind, records, preliminary, language: this.deps.language?.() ?? 'en' })

      onProgress('sent')
      let raw = await session.ask(prompt, schema, controller.signal, onProgress)
      let outcome = parsePreferenceOutput(kind, raw, ids)
      if (!outcome.ok) {
        onProgress('repair', String(outcome.errors.length))
        raw = await session.ask(buildPreferenceRepairPrompt(outcome.errors), schema, controller.signal, onProgress)
        outcome = parsePreferenceOutput(kind, raw, ids)
      }
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))

      const content = {
        kind,
        answer: outcome.answer,
        preliminary,
        recordCount: records.length,
        truncated: total - records.length
      } as StoredProfileContent
      const profile = db.savePreferenceProfile(
        { content, records, inputRevision: revision, model: this.deps.model() },
        this.now()
      )
      onProgress('done', '1')
      // Ratings changed while the model worked: the version is saved, but it is already outdated.
      return { status: 'built', profile, changedDuringBuild: db.feedbackRevision(kind) !== revision }
    } catch (error) {
      const reason = controller.signal.reason
      if (reason === 'cancelled') throw appError('cancelled')
      if (reason === 'timeout') throw appError('timeout')
      const message = userMessage(error)
      throw message.startsWith('E:') ? new Error(message) : new Error(errorMessage('noAnswer', message))
    } finally {
      clearTimeout(timer)
      this.building = null
      this.deps.onChanged?.()
    }
  }
}
