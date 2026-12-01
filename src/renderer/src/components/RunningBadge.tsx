import { useEffect, useState } from 'react'
import type { RunTrigger } from '../../../shared/types'
import { useI18n, type MessageKey } from '../i18n'

/** Floating indicator, bottom right over everything, while a search (manual or scheduled) runs. */
export function RunningBadge(props: { onOpen(): void }) {
  const { t } = useI18n()
  const [running, setRunning] = useState<RunTrigger | null>(null)
  const [last, setLast] = useState<{ key: MessageKey; detail: string } | null>(null)

  useEffect(() => {
    void window.api.search.isRunning().then((r) => setRunning((cur) => cur ?? (r ? 'manual' : null)))
    const id = window.api.onEvent((e) => {
      if (e.type === 'search_started') {
        setRunning(e.trigger)
        setLast(null)
      } else if (e.type === 'search_progress') {
        setLast({ key: `progress.${e.key}` as MessageKey, detail: e.detail ?? '' })
      } else if (e.type === 'search_finished') {
        setRunning(null)
      }
    })
    return () => window.api.offEvent(id)
  }, [])

  if (!running) return null
  return (
    <button className="running-badge" onClick={props.onOpen} role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>
        <b>{running === 'schedule' ? t('search.badgeScheduled') : t('search.badge')}</b>
        {last && <span className="running-detail">{t(last.key, { detail: last.detail })}</span>}
      </span>
    </button>
  )
}
