import type { AiKind } from '../shared/ai-activity'
import { parseErrorMessage } from '../shared/errors'
import { NOTIFICATIONS_MAX, type AppNotification } from '../shared/notifications'
import type { JobImportResult } from '../shared/search/job-import-constants'

type NewNotification = Partial<Pick<AppNotification, 'url' | 'error' | 'jobImport' | 'items'>> &
  Pick<AppNotification, 'level' | 'kind'>

/**
 * Plan 4.8 addendum: the notification center's history for the current run of the app, kept in main so that closing
 * a dialog, switching pages or reloading the window loses nothing. Oldest first, in the order tasks finished. Only
 * warnings and errors are added; each finished task adds at most one entry.
 */
export class NotificationCenter {
  private list: AppNotification[] = []
  private nextId = 1

  constructor(
    private readonly onChange: (list: AppNotification[]) => void = () => {},
    private readonly now: () => Date = () => new Date()
  ) {}

  all(): AppNotification[] {
    return this.list
  }

  add(n: NewNotification): AppNotification {
    const entry: AppNotification = {
      id: this.nextId++,
      level: n.level,
      kind: n.kind,
      finishedAt: this.now().toISOString(),
      url: n.url ?? null,
      error: n.error ?? null,
      jobImport: n.jobImport ?? null,
      items: n.items ?? []
    }
    this.list = [...this.list, entry].slice(-NOTIFICATIONS_MAX)
    this.onChange(this.list)
    return entry
  }

  /**
   * Plan 4.8: the user dismissed one entry (its ×). Only that entry goes; the others keep their order. Unknown id =
   * already gone (e.g. dismissed in another window): nothing changes.
   */
  dismiss(id: number): AppNotification[] {
    const next = this.list.filter((n) => n.id !== id)
    if (next.length !== this.list.length) {
      this.list = next
      this.onChange(this.list)
    }
    return this.list
  }

  /** A task failed. A Stop by the user is not an error and adds nothing. */
  error(kind: AiKind, message: string, url: string | null = null): void {
    if (parseErrorMessage(message)?.code === 'cancelled') return
    this.add({ level: 'error', kind, error: message, url })
  }

  /**
   * Adding a job by URL ended (plan 4.8): nothing added → warning; added or updated with mismatches → warning;
   * added cleanly → nothing (the jobs list shows it).
   */
  jobImport(url: string, result: JobImportResult): void {
    if ((result.status === 'added' || result.status === 'updated') && result.issues.length === 0) return
    this.add({ level: 'warning', kind: 'job_import', url, jobImport: result })
  }

  /** A batch task ended with some items failed: one warning listing them. */
  failedItems(kind: AiKind, items: { name: string; message: string }[]): void {
    if (items.length) this.add({ level: 'warning', kind, items })
  }
}

/**
 * Runs a task the user started and reports its failure to the center. A refusal before the task started (busy,
 * missing data, not signed in) is not a finished task: it is shown where the user clicked and adds nothing here. The
 * task counts as started once the AI gate holds its kind right after the call (services claim it synchronously).
 */
export async function reported<T>(
  center: NotificationCenter,
  gate: { current: { kind: AiKind } | null },
  kind: AiKind,
  run: () => Promise<T>,
  url: string | null = null
): Promise<T> {
  const promise = run()
  const started = gate.current?.kind === kind
  try {
    return await promise
  } catch (e) {
    if (started) center.error(kind, e instanceof Error ? e.message : String(e), url)
    throw e
  }
}
