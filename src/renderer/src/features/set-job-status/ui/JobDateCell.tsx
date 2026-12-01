import type { JobDateField, JobRow } from '@contract/types'
import { setJobDate } from '@/entities/job'
import { useI18n } from '@/shared/i18n'

/** Day picker for the applied/rejected date (YYYY-MM-DD in the database); `onResult` gets null or the error. */
export function JobDateCell(props: { job: JobRow; field: JobDateField; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const value = props.job[props.field]
  function change(date: string | null) {
    setJobDate(props.job.id, props.field, date).then(() => props.onResult(null), props.onResult)
  }
  return (
    <div className="date-cell">
      <input type="date" value={value ?? ''} onChange={(e) => change(e.target.value || null)} />
      {value && (
        <button className="x" title={t('job.clearDate')} aria-label={t('job.clearDate')} onClick={() => change(null)}>
          ×
        </button>
      )}
    </div>
  )
}
