import { JOB_VALIDITY, type JobValidity } from '@contract/search/feedback'
import type { JobRow } from '@contract/types'
import { setJobValidity } from '@/entities/job'
import { useI18n } from '@/shared/i18n'

/** Is the posting real and current. Changing it keeps my rating, note, status and dates. */
export function JobValiditySelect(props: { job: JobRow; onResult(error: unknown): void }) {
  const { t } = useI18n()
  return (
    <label className="field inline">
      <span>{t('validity.label')}</span>
      <select
        className={`validity-select ${props.job.validity}`}
        value={props.job.validity}
        onChange={(e) =>
          setJobValidity(props.job.id, e.target.value as JobValidity, t('validity.setByUser')).then(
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
      {props.job.validityReason && <small className="muted">{props.job.validityReason}</small>}
    </label>
  )
}
