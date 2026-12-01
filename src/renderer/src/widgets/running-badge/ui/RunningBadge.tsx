import { useSearchRun } from '@/entities/search-run'
import { useI18n } from '@/shared/i18n'

/** Floating indicator, bottom right over everything, while a search (manual or scheduled) runs. */
export function RunningBadge(props: { onOpen(): void }) {
  const { t } = useI18n()
  const { running, progress } = useSearchRun()
  const last = progress.at(-1)

  if (!running) return null
  return (
    <button className="running-badge" onClick={props.onOpen} role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>
        <b>{running === 'schedule' ? t('search.badgeScheduled') : t('search.badge')}</b>
        {last && <span className="running-detail">{t(last.key, { detail: last.detail ?? '' })}</span>}
      </span>
    </button>
  )
}
