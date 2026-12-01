import type { LimitsState, LimitWindow } from '@contract/types'

/** Warn when this share of a window (or less) is left. */
export const LOW_REMAINING_PERCENT = 10

export type WindowLevel = 'ok' | 'low' | 'exhausted'

export function windowLevel(w: LimitWindow, allowed: boolean | null): WindowLevel {
  if (w.usedPercent >= 100 || allowed === false) return 'exhausted'
  return 100 - w.usedPercent <= LOW_REMAINING_PERCENT ? 'low' : 'ok'
}

/** The worst level over all windows, or null when nothing is known. */
export function worstLevel(state: LimitsState | null): WindowLevel | null {
  if (state?.state !== 'ok' || state.limits.windows.length === 0) return null
  const levels = state.limits.windows.map((w) => windowLevel(w, state.limits.allowed))
  return levels.includes('exhausted') ? 'exhausted' : levels.includes('low') ? 'low' : 'ok'
}
