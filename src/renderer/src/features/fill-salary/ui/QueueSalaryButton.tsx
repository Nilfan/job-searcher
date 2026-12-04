import type { JobRow } from '@contract/types'
import { useI18n } from '@/shared/i18n'
import { CheckIcon } from '@/shared/ui'
import { toggleSalaryQueue, useSalaryQueue } from '../model/queue'

/**
 * Plan 7.14: adds the job to the salary lookup queue, or takes it out again. No model call. When the salary is
 * already known, the button offers a repeated lookup instead (it only runs if the user turns that option on in the
 * run dialog). The queued state is in the text and a check mark, not only in color.
 */
export function QueueSalaryButton({ job }: { job: JobRow }) {
  const { t } = useI18n()
  const queued = useSalaryQueue().has(job.id)
  const known = job.salaries.length > 0
  const name = `${job.title} — ${job.company}`
  const label = queued ? t('salaryQueue.queued') : known ? t('salaryQueue.addAgain') : t('salaryQueue.add')
  const hint = queued
    ? t('salaryQueue.removeHint', { name })
    : known
      ? t('salaryQueue.addAgainHint', { name })
      : t('salaryQueue.addHint', { name })
  return (
    <button
      type="button"
      className={`small queue-button${queued ? ' queued' : ''}`}
      aria-label={hint}
      title={hint}
      onClick={() => toggleSalaryQueue(job.id)}
    >
      {queued && <CheckIcon />}
      {label}
    </button>
  )
}
