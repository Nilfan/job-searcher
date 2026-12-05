import type { LimitWindow } from '@contract/types'
import { useI18n } from '@/shared/i18n'
import { windowLevel } from '../model/levels'
import type { UsageLimitsData } from '../model/useUsageLimits'
import { WarningIcon } from './WarningIcon'

/**
 * Plan usage bars next to the model picker: how much of each window is used, and a warning when little is left.
 * Plan 8.2: also Claude's (`provider="claude"`): read from the last answer, so no refresh and a line saying when.
 */
export function UsageLimitsPanel(
  props: Omit<UsageLimitsData, 'refresh'> & { refresh?: () => Promise<void>; provider?: 'openai' | 'claude' }
) {
  const { t, locale } = useI18n()
  const { state, loading, refresh } = props
  const claude = props.provider === 'claude'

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
        {refresh && (
          <button
            className="icon small"
            onClick={() => void refresh()}
            disabled={loading}
            title={t('limits.refresh')}
            aria-label={t('limits.refresh')}
          >
            ↻
          </button>
        )}
      </div>
      {claude && state?.state === 'ok' && (
        <div className="hint">
          {t('limits.claude.asOf', {
            time: new Date(state.limits.checkedAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
          })}
        </div>
      )}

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
              ? t(claude ? 'limits.claude.exhaustedTip' : 'limits.exhaustedTip', { time: resets(w) || '—' })
              : t(claude ? 'limits.claude.lowTip' : 'limits.lowTip', { left: 100 - used })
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
