import type { DroppedJob } from '@contract/types'
import { restoreDroppedJob } from '@/entities/dropped-job'
import { useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'

/**
 * "Add to jobs" for a dropped job, or the date it was added; `onResult` gets null on success or the error, and
 * `onRestored` runs after a success (the list then offers to open the job in Found jobs).
 */
export function RestoreDroppedButton(props: { job: DroppedJob; onResult(error: unknown): void; onRestored?(): void }) {
  const { t, locale } = useI18n()
  const d = props.job
  if (d.restoredJobId)
    return <span className="badge ok">{t('dropped.added', { date: formatDateTime(d.restoredAt, locale) })}</span>
  if (!d.url) return <span className="muted small">{t('dropped.noUrl')}</span>
  return (
    <button
      onClick={() =>
        restoreDroppedJob(d.id).then(() => {
          props.onResult(null)
          props.onRestored?.()
        }, props.onResult)
      }
    >
      {t('dropped.add')}
    </button>
  )
}
