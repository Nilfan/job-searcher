import { JOB_VALIDITY, type JobValidity } from '@contract/search/feedback'
import type { JobRow } from '@contract/types'
import { setJobValidity } from '@/entities/job'
import { useI18n } from '@/shared/i18n'

/**
 * Is the posting real and current. Changing it keeps my rating, note, status and dates; a later search keeps
 * my choice unless the posting itself proves it open or closed. `compact`: for a table row (no visible label).
 */
export function JobValiditySelect(props: { job: JobRow; compact?: boolean; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const { job } = props
  const title = [job.validityReason, job.validitySource === 'user' ? t('validity.setByUser') : null]
    .filter(Boolean)
    .join(' · ')
  const select = (
    <select
      className={`validity-select ${job.validity}`}
      aria-label={props.compact ? t('validity.label') : undefined}
      title={title || undefined}
      value={job.validity}
      onChange={(e) =>
        setJobValidity(job.id, e.target.value as JobValidity, t('validity.setByUser')).then(
          () => props.onResult(null),
          props.onResult
        )
      }
    >
      {JOB_VALIDITY.map((v) => (
        <option key={v} value={v}>
          {t(`validity.${v}`)}
        </option>
      ))}
    </select>
  )
  if (props.compact) return select
  return (
    <label className="field inline">
      <span>{t('validity.label')}</span>
      {select}
      {title && <small className="muted">{title}</small>}
    </label>
  )
}
