import { JOB_STATUSES, type JobRow, type JobStatus } from '@contract/types'
import { setJobStatus } from '@/entities/job'
import { useI18n } from '@/shared/i18n'

/** Status drop-down of a job; `onResult` gets null on success or the error. */
export function JobStatusSelect(props: { job: JobRow; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const value = props.job.status
  function change(status: JobStatus | null) {
    setJobStatus(props.job.id, status).then(() => props.onResult(null), props.onResult)
  }
  return (
    <select
      className={`status-select ${value ?? 'none'}`}
      value={value ?? ''}
      onChange={(e) => change((e.target.value || null) as JobStatus | null)}
    >
      <option value="">{t('status.none')}</option>
      {JOB_STATUSES.map((s) => (
        <option key={s} value={s}>
          {t(`status.${s}`)}
        </option>
      ))}
    </select>
  )
}
