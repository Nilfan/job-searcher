import { appError, errorMessage } from '../../shared/errors'
import type { RoleImport } from '../../shared/search/resume-roles'
import type { AiGate } from '../ai-gate'
import type { AppDb } from '../db'
import type { ProgressFn, ResearchAdapter } from '../search/adapters'
import { userMessage } from '../search/service'
import { buildRoleImportPrompt, buildRoleImportRepairPrompt } from './prompt'
import { parseRoleImport, roleImportJsonSchema } from './validate'

const DEFAULT_TIMEOUT_MS = 5 * 60_000

export interface RoleImportServiceDeps {
  db: AppDb
  adapter: ResearchAdapter
  /** Sign-in check of the account selected in the menu. */
  canUse: () => Promise<boolean>
  timeoutMs?: number
  /** One ChatGPT request at a time across the app. */
  gate?: AiGate
}

/**
 * "Import roles and stack" (plan 9.3), on request only. Reads the SAVED original resume (never the summary), asks the
 * app's model with web access off and returns grounded suggestions. Nothing is saved: the user reviews, edits and
 * confirms them in the dialog, and they go into the page draft of the role rules.
 */
export class RoleImportService {
  private running: AbortController | null = null

  constructor(private readonly deps: RoleImportServiceDeps) {}

  cancel(): void {
    this.running?.abort('cancelled')
  }

  async extract(onProgress: ProgressFn = () => {}): Promise<RoleImport> {
    const { db, adapter } = this.deps
    if (this.running) throw appError('aiBusy')
    const resume = db.getResume()?.text.trim() ?? ''
    if (!resume) throw appError('summaryNeedsResume')
    const release = this.deps.gate?.claim('resume_roles') ?? (() => {})
    const controller = new AbortController()
    this.running = controller
    const timer = setTimeout(() => controller.abort('timeout'), this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      if (adapter.name !== 'fake' && !(await this.deps.canUse())) throw appError('signInFirst')
      const schema = roleImportJsonSchema()
      const session = adapter.startSession({ web: 'off' })
      onProgress('sent')
      let outcome = parseRoleImport(
        await session.ask(buildRoleImportPrompt(resume), schema, controller.signal, onProgress),
        resume
      )
      if (!outcome.ok) {
        onProgress('repair', String(outcome.errors.length))
        outcome = parseRoleImport(
          await session.ask(buildRoleImportRepairPrompt(outcome.errors), schema, controller.signal, onProgress),
          resume
        )
      }
      if (!outcome.ok) throw appError('schemaFailedTwice', outcome.errors.slice(0, 5).join('; '))
      onProgress('done')
      return { roles: outcome.roles, stack: outcome.stack, dropped: outcome.dropped }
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
    }
  }
}
