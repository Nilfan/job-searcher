import { parseErrorMessage } from '../shared/errors'
import type { Schedule, ScheduleInput, ScheduleResult } from '../shared/types'
import type { AppDb } from './db'
import { dueOccurrence, nextOccurrence, validateSchedule } from './schedule-rules'
import type { ProgressFn } from './search/adapters'
import type { SearchService } from './search/service'

const TICK_MS = 30_000
/** A scheduled launch is skipped if any search started within this window, unless the plan says otherwise. */
export const RECENT_RUN_MS = 2 * 60 * 60_000

/**
 * Runs scheduled searches. Every plan only says "start a search at these times".
 * - Several plans due at once → one search; all of them are marked handled.
 * - A launch missed while the app was closed fires once on the next start.
 * - If any search started in the last 2 hours, the launch is skipped — unless a due plan has "run if recent" on.
 *   A search, or any other ChatGPT request, running right now always blocks a scheduled launch.
 * - Manual searches are never limited by these rules.
 * - No retries: if the search cannot start, the reason is recorded and the plan waits for its next time.
 */
export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly deps: {
      db: AppDb
      search: SearchService
      onProgress: ProgressFn
      onChanged: () => void
      now?: () => Date
      /** True while any ChatGPT request runs (preferences, company fill, job check, chat). */
      aiBusy?: () => boolean
    }
  ) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  start(): void {
    void this.tick()
    this.timer = setInterval(() => void this.tick(), TICK_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  list(): Schedule[] {
    const now = this.now()
    return this.deps.db.listSchedules().map(({ lastHandledAt: _, ...s }) => ({
      ...s,
      nextRunAt: s.enabled ? (nextOccurrence(s, now)?.toISOString() ?? null) : null
    }))
  }

  create(input: ScheduleInput): Schedule[] {
    this.deps.db.createSchedule(validateSchedule(input, this.now()), this.now())
    return this.list()
  }

  update(id: number, input: ScheduleInput): Schedule[] {
    this.deps.db.updateSchedule(id, validateSchedule(input, this.now()), this.now())
    return this.list()
  }

  remove(id: number): Schedule[] {
    this.deps.db.deleteSchedule(id)
    return this.list()
  }

  /** Checks all plans once. Returns the started run's promise, if any (useful in tests). */
  tick(): Promise<unknown> | null {
    const { db, search } = this.deps
    const now = this.now()
    const due = db
      .listSchedules()
      .map((s) => ({ s, occurrence: dueOccurrence(s, new Date(s.lastHandledAt), now) }))
      .filter((x): x is { s: (typeof x)['s']; occurrence: Date } => x.occurrence !== null)
    if (due.length === 0) return null

    const mark = (result: ScheduleResult, runId: number | null) => {
      for (const { s, occurrence } of due) db.markScheduleHandled(s.id, occurrence, result, runId, now)
      this.deps.onChanged()
    }

    if (search.running || this.deps.aiBusy?.()) {
      mark('skipped_running', null)
      return null
    }
    const lastStart = db.lastRunStartedAt()
    const recent = lastStart !== null && now.getTime() - lastStart.getTime() < RECENT_RUN_MS
    if (recent && !due.some(({ s }) => s.runIfRecent)) {
      mark('recentRun', null)
      return null
    }

    // Mark first, so a tick during the (minutes-long) run does not fire or overwrite the result.
    mark('started', null)
    const run = search.run(this.deps.onProgress, 'schedule')
    return run.then(
      (summary) => {
        mark('started', summary.id)
      },
      (error: unknown) => {
        const code = parseErrorMessage(error instanceof Error ? error.message : String(error))?.code
        mark(code ?? 'noAnswer', null)
      }
    )
  }
}
