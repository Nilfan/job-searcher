import { appError } from '../shared/errors'
import type { AiActivity, AiKind } from '../shared/ai-activity'

/**
 * One ChatGPT request at a time, across the whole app: a search, a preference build, a company fill, a job
 * verification or a chat reply. A service claims the gate synchronously, before its first await, and calls the
 * returned release in `finally` (on success, error and cancel alike). A second claim fails with E:aiBusy.
 * Short CLI calls (version, sign-in status, model list, limits) do not use plan usage and do not claim it.
 */
export class AiGate {
  private activity: AiActivity | null = null

  constructor(
    private readonly onChange: (activity: AiActivity | null) => void = () => {},
    private readonly now: () => Date = () => new Date()
  ) {}

  get current(): AiActivity | null {
    return this.activity
  }

  get busy(): boolean {
    return this.activity !== null
  }

  /** Claims the gate or throws E:aiBusy. Returns the release function; calling it twice is harmless. */
  claim(kind: AiKind, trigger: AiActivity['trigger'] = 'manual'): () => void {
    if (this.activity) throw appError('aiBusy')
    const mine: AiActivity = { kind, trigger, startedAt: this.now().toISOString() }
    this.activity = mine
    this.onChange(mine)
    return () => {
      if (this.activity !== mine) return
      this.activity = null
      this.onChange(null)
    }
  }
}
