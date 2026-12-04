import type { CompanyRecord } from '@contract/types'
import { useI18n } from '@/shared/i18n'
import { setFillSelected, useFillSelection } from '../model/selection'

/**
 * Plan 7.14: in the company card, ticks the company in the list for the batch basic information fill, or unticks
 * it. Never starts a model request by itself; the fill runs from "Fill Basic Information" above the list.
 */
export function QueueBasicInfoButton({ company }: { company: CompanyRecord }) {
  const { t } = useI18n()
  const queued = useFillSelection().has(company.id)
  const hint = queued
    ? t('fill.queue.removeHint', { name: company.name })
    : t('fill.queue.addHint', { name: company.name })
  return (
    <button
      type="button"
      className={queued ? 'queued' : undefined}
      title={hint}
      aria-label={hint}
      onClick={() => setFillSelected([company.id], !queued)}
    >
      {queued ? t('fill.queue.remove') : t('fill.queue.add')}
    </button>
  )
}
