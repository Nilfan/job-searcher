import { useEffect, useState } from 'react'
import type { LimitsState, LimitWindow } from '../../../shared/types'
import { useI18n } from '../i18n'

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

export interface UsageLimitsData {
  state: LimitsState | null
  loading: boolean
  refresh(): Promise<void>
}

/** Usage limits from the main process (cached there), kept up to date by its events. */
export function useUsageLimits(): UsageLimitsData {
  const [state, setState] = useState<LimitsState | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    void window.api.limits.get().then(setState)
    const id = window.api.onEvent((e) => {
      if (e.type === 'limits_changed') setState(e.limits)
    })
    return () => window.api.offEvent(id)
  }, [])

  async function refresh() {
    setLoading(true)
    try {
      setState(await window.api.limits.get(true))
    } finally {
      setLoading(false)
    }
  }

  return { state, loading, refresh }
}

export function WarningIcon(props: { title: string; level: WindowLevel }) {
  return (
    <span className={`limit-warning ${props.level}`} title={props.title} aria-label={props.title} role="img">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M8 1.5 15 14H1L8 1.5Z" fill="currentColor" />
        <path d="M8 6v4" stroke="var(--warning-ink)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="8" cy="12" r="0.9" fill="var(--warning-ink)" />
      </svg>
    </span>
  )
}

/** Plan usage bars next to the model picker: how much of each window is used, and a warning when little is left. */
export function UsageLimitsPanel(props: UsageLimitsData) {
  const { t, locale } = useI18n()
  const { state, loading, refresh } = props

  const label = (w: LimitWindow) => {
    if (w.durationMins === 300) return t('limits.fiveHour')
    if (w.durationMins === 10080) return t('limits.weekly')
    if (w.durationMins === null) return t('limits.window')
    return w.durationMins % 1440 === 0
      ? t('limits.days', { n: w.durationMins / 1440 })
      : t('limits.hours', { n: Math.round(w.durationMins / 60) })
  }
  const resets = (w: LimitWindow) => {
    if (!w.resetsAt) return ''
    const d = new Date(w.resetsAt)
    const sameDay = d.toDateString() === new Date().toDateString()
    return d.toLocaleString(
      locale,
      sameDay ? { timeStyle: 'short' } : { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    )
  }

  return (
    <div className="limits">
      <div className="limits-head">
        <span>
          {t('limits.title')}
          {state?.state === 'ok' && state.limits.planType === 'demo' && <span className="badge demo">demo</span>}
        </span>
        <button
          className="icon small"
          onClick={() => void refresh()}
          disabled={loading}
          title={t('limits.refresh')}
          aria-label={t('limits.refresh')}
        >
          ↻
        </button>
      </div>

      {state === null || (loading && state.state !== 'ok') ? (
        <div className="hint">{t('limits.loading')}</div>
      ) : state.state === 'error' ? (
        <div className="hint" title={state.message}>
          {t('limits.error')}
        </div>
      ) : state.state === 'none' ? (
        <div className="hint">{t('limits.signedOut')}</div>
      ) : state.limits.windows.length === 0 ? (
        <div className="hint">{t('limits.notReported')}</div>
      ) : (
        state.limits.windows.map((w, i) => {
          const level = windowLevel(w, state.limits.allowed)
          const used = Math.round(w.usedPercent)
          const tip =
            level === 'exhausted'
              ? t('limits.exhaustedTip', { time: resets(w) || '—' })
              : t('limits.lowTip', { left: 100 - used })
          return (
            <div key={i} className={`limit ${level}`}>
              <div className="limit-row">
                <span>{label(w)}</span>
                <span className="limit-value">
                  {level !== 'ok' && <WarningIcon level={level} title={tip} />}
                  {t('limits.used', { n: used })}
                </span>
              </div>
              <div
                className="bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={used}
                aria-label={label(w)}
              >
                <div className="bar-fill" style={{ width: `${Math.max(used, 2)}%` }} />
              </div>
              {w.resetsAt && <div className="hint">{t('limits.resets', { time: resets(w) })}</div>}
            </div>
          )
        })
      )}
    </div>
  )
}
