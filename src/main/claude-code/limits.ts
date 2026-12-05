import { readFileSync, writeFileSync } from 'node:fs'
import type { LimitWindow, LimitsState, UsageLimits } from '../../shared/types'

/**
 * Plan 8.2: Claude's subscription limits, as the CLI reports them in its `rate_limit_event` (stream-json) with each
 * answer. There is no way to read them without a request (`/usage` is interactive) and the app never reads the
 * sign-in token, so they are known only after an answer. The per-window breakdown is marked internal by the CLI:
 * it is read defensively, with the documented top-level fields as the fallback.
 */

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** The CLI's windows the app shows: the 5-hour session and the weekly limit (others are per-model or overage). */
const WINDOWS: Record<string, number> = { five_hour: 300, seven_day: 10080 }

function windowFrom(minutes: number, utilization: number | null, resetsAt: number | null): LimitWindow | null {
  if (utilization === null) return null
  return {
    durationMins: minutes,
    // A fraction (0–1) by the CLI's own description; above 1 when usage ran past the cap.
    usedPercent: Math.min(100, Math.max(0, utilization * 100)),
    resetsAt: resetsAt !== null ? new Date(resetsAt * 1000).toISOString() : null
  }
}

/** One `rate_limit_info` → limits the app can show; null when it carries no usable numbers. */
export function claudeLimitsFrom(info: unknown, now: Date, plan: string | null = null): UsageLimits | null {
  const i = obj(info)
  if (!i) return null
  const windows: LimitWindow[] = []
  const unified = obj(i.unifiedWindows)
  if (unified)
    for (const [key, minutes] of Object.entries(WINDOWS)) {
      const w = obj(unified[key])
      const parsed = w && windowFrom(minutes, num(w.utilization), num(w.resetsAt))
      if (parsed) windows.push(parsed)
    }
  if (windows.length === 0 && typeof i.rateLimitType === 'string' && WINDOWS[i.rateLimitType]) {
    const parsed = windowFrom(WINDOWS[i.rateLimitType], num(i.utilization), num(i.resetsAt))
    if (parsed) windows.push(parsed)
  }
  if (windows.length === 0) return null
  return {
    windows,
    allowed: i.status === 'rejected' ? false : i.status === 'allowed' || i.status === 'allowed_warning' ? true : null,
    reached: i.status === 'rejected' ? 'rejected' : null,
    planType: plan,
    checkedAt: now.toISOString()
  }
}

/** Windows whose reset time has passed say nothing about now: they are dropped. */
export function currentLimits(limits: UsageLimits | null, now: Date): LimitsState {
  if (!limits) return { state: 'none' }
  const windows = limits.windows.filter((w) => !w.resetsAt || new Date(w.resetsAt) > now)
  if (windows.length === 0) return { state: 'none' }
  // A refusal belongs to a window; once its windows reset, it no longer holds.
  const fresh = windows.length === limits.windows.length
  return {
    state: 'ok',
    limits: {
      ...limits,
      windows,
      allowed: fresh ? limits.allowed : null,
      reached: fresh ? limits.reached : null
    }
  }
}

/** The last limits read, kept in a small file of the app (no account data), so they survive a restart. */
export class ClaudeLimitsStore {
  private last: UsageLimits | null = null

  constructor(
    private readonly file: string,
    private readonly now: () => Date = () => new Date()
  ) {
    try {
      const raw = obj(JSON.parse(readFileSync(file, 'utf8')))
      if (raw && Array.isArray(raw.windows) && typeof raw.checkedAt === 'string')
        this.last = raw as unknown as UsageLimits
    } catch {
      this.last = null
    }
  }

  get(): LimitsState {
    return currentLimits(this.last, this.now())
  }

  /** Keeps the newest limits; returns the state to show, or null when the event carried nothing usable. */
  update(info: unknown, plan: string | null): LimitsState | null {
    const limits = claudeLimitsFrom(info, this.now(), plan)
    if (!limits) return null
    this.last = limits
    try {
      writeFileSync(this.file, JSON.stringify(limits, null, 2))
    } catch {
      // Not kept across a restart; still shown now.
    }
    return this.get()
  }
}
