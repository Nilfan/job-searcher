import { companyCompleteness, missingBasicFields } from '@contract/search/company-info-constants'
import type { CompanyRecord } from '@contract/types'
import { useI18n, type MessageKey } from '@/shared/i18n'

/** Empty / Partial / Basic information, computed from the stored fields; a partial one names what is missing. */
export function CompletenessBadge({ company }: { company: CompanyRecord }) {
  const { t } = useI18n()
  const level = companyCompleteness(company)
  const missing = missingBasicFields(company).map((f) => t(`companies.field.${f}` as MessageKey))
  const hint = level === 'basic' ? t('completeness.basicHint') : t('fill.missing', { fields: missing.join(', ') })
  return (
    <span className={`badge completeness ${level}`} title={hint}>
      {t(`completeness.${level}`)}
      {level === 'partial' && <span className="visually-hidden">: {hint}</span>}
    </span>
  )
}
