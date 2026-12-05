import { appError, errorMessage } from '../../shared/errors'
import { PROFILE_KINDS, type ProfileKind } from '../../shared/search/feedback'
import {
  MAX_PREFERENCES,
  PRELIMINARY_BELOW,
  PROFILE_FORMAT,
  preferenceJsonSchema,
  type PreferenceDirection,
  type StoredProfileContent
} from '../../shared/search/preferences'
import type { Language, PreferenceBuildResult, PreferenceState } from '../../shared/types'
import type { AppDb } from '../db'
import type { AiGate } from '../ai-gate'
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
  /** Sign-in check of the account selected in the menu. */
  canUse: () => Promise<boolean>
  language?: () => Language
  timeoutMs?: number
  now?: () => Date
  /** A build started or finished: windows refresh the profile state. */
  onChanged?: () => void
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

/**
 * Builds preference profiles on request only, as separate preference cards (Stage 3.5). Reads rated or noted records from the database, asks the model
 * in a session with web access switched off, validates the answer (one repair at most), and saves a new version
 * in one transaction. A failed, cancelled or timed-out build saves nothing: the previous version stays.
 * Stage 3.7: the user's own preferences are never rewritten; the model gets only the places they leave free
 * (MAX_PREFERENCES in total) and is told which cards the user deleted, which are also dropped on save.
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

  /**
   * Both profiles, without calling the model: latest version, outdated or not, how many records are rated and
   * how many of those have only a name.
   */
  state(): PreferenceState[] {
    const { db } = this.deps
    return PROFILE_KINDS.map((kind) => {
      const profile = db.latestPreferenceProfile(kind)
      const { records, total } = db.preferenceInputs(kind)
      return {
        kind,
        profile,
        stale: profile !== null && profile.inputRevision !== db.feedbackRevision(kind),
        inputCount: total,
        versionCount: db.preferenceProfileCount(kind),
        onlyNameCount: records.filter((r) => r.onlyName).length,
        building: this.building?.kind === kind,
        items: db.preferenceItems(kind)
      }
    })
  }

  /**
   * Deletes all saved versions of one profile on the user's request. Not while any profile is being built:
   * the build would save a version right after. Ratings and notes stay; the profile can be built again.
   */
  clear(kind: ProfileKind): { deleted: number } {
    if (this.building) throw appError('preferencesBusy')
    const deleted = this.deps.db.clearPreferenceProfiles(kind)
    this.deps.onChanged?.()
    return { deleted }
  }

  /** Switches one preference card on or off. Allowed during a build: it only changes the saved version. */
  setEnabled(profileId: number, index: number, enabled: boolean): void {
    this.deps.db.setPreferenceEnabled(profileId, index, enabled)
    this.deps.onChanged?.()
  }

  // ---- Stage 3.7: managing entries by hand. No model call; allowed during a build (the save re-checks room). ----

  /** Deletes a generated card; a rebuild will not bring it back. */
  dismiss(profileId: number, index: number): void {
    this.deps.db.dismissPreference(profileId, index, this.now())
    this.deps.onChanged?.()
  }

  addCustom(kind: ProfileKind, text: string, direction: PreferenceDirection): void {
    this.deps.db.addCustomPreference(kind, text, direction, this.now())
    this.deps.onChanged?.()
  }

  updateCustom(id: number, text: string, direction: PreferenceDirection): void {
    this.deps.db.updateCustomPreference(id, text, direction, this.now())
    this.deps.onChanged?.()
  }

  setCustomEnabled(id: number, enabled: boolean): void {
    this.deps.db.setCustomPreferenceEnabled(id, enabled, this.now())
    this.deps.onChanged?.()
  }

  deleteCustom(id: number): void {
    this.deps.db.deleteCustomPreference(id)
    this.deps.onChanged?.()
  }

  async build(kind: ProfileKind, onProgress: ProgressFn = () => {}): Promise<PreferenceBuildResult> {
    const { db, adapter } = this.deps
    if (this.building) throw appError('preferencesBusy')
    const release = this.deps.gate?.claim('preferences') ?? (() => {})
    const controller = new AbortController()
    // Claimed before any await, so a second click cannot start a parallel build.
    this.building = { kind, controller }
    this.deps.onChanged?.()
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      // The user's own preferences keep their places; the model may fill only what is left.
      const custom = db.customPreferences(kind)
      const room = MAX_PREFERENCES - custom.length
      if (room <= 0) return { status: 'no_room' }
      // Records and their revision are read together; nothing is read from the web.
      const { records, revision, total } = db.preferenceInputs(kind)
      if (records.length === 0) return { status: 'no_input' }
      // Ratings without anything to explain them: no conclusion is possible, so the model is not asked.
      if (records.every((r) => r.onlyName)) return { status: 'insufficient', onlyNameCount: records.length }
      if (adapter.name !== 'fake' && !(await this.deps.canUse())) throw appError('signInFirst')

      const preliminary = total < PRELIMINARY_BELOW
      const schema = preferenceJsonSchema(kind)
      const session = adapter.startSession({ web: 'off' })
      const prompt = buildPreferencePrompt({
        kind,
        records,
        preliminary,
        language: this.deps.language?.() ?? 'en',
        limit: room,
        custom: custom.map((c) => ({ text: c.text, direction: c.direction })),
        dismissed: db.dismissedPreferences(kind)
      })

      onProgress('sent')
      let raw = await session.ask(prompt, schema, controller.signal, onProgress)
      let outcome = parsePreferenceOutput(kind, raw, records, room)
      if (!outcome.ok) {
        onProgress('repair', String(outcome.errors.length))
        raw = await session.ask(buildPreferenceRepairPrompt(outcome.errors), schema, controller.signal, onProgress)
        outcome = parsePreferenceOutput(kind, raw, records, room)
      }
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))

      const content = {
        format: PROFILE_FORMAT,
        kind,
        answer: outcome.answer,
        preliminary,
        recordCount: records.length,
        truncated: total - records.length
      } as StoredProfileContent
      const { profile, trimmed } = db.savePreferenceProfile(
        { content, records, inputRevision: revision, model: this.deps.model() },
        this.now()
      )
      onProgress('done', '1')
      // Ratings changed while the model worked: the version is saved, but it is already outdated.
      return { status: 'built', profile, changedDuringBuild: db.feedbackRevision(kind) !== revision, trimmed }
    } catch (error) {
      const reason = controller.signal.reason
      if (reason === 'cancelled') throw appError('cancelled')
      if (reason === 'timeout') throw appError('timeout')
      const message = userMessage(error)
      throw message.startsWith('E:') ? new Error(message) : new Error(errorMessage('noAnswer', message))
    } finally {
      clearTimeout(timer)
      this.building = null
      release()
      this.deps.onChanged?.()
    }
  }
}
