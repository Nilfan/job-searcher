import { companyFillStatus, missingBasicFields } from '@contract/search/company-info-constants'
import type { CompanyRecord } from '@contract/types'
import { useI18n, type MessageKey } from '@/shared/i18n'

/**
 * Empty / Partial / Basic information, computed from the stored fields; a partial one names what is missing.
 * Plan 7.17: "Needs clarification" while the last lookup found several organisations and none was picked.
 */
export function CompletenessBadge({ company }: { company: CompanyRecord }) {
  const { t } = useI18n()
  const level = companyFillStatus(company)
  const missing = missingBasicFields(company).map((f) => t(`companies.field.${f}` as MessageKey))
  const hint =
    level === 'needs_clarification'
      ? t('completeness.needs_clarificationHint')
      : level === 'basic'
        ? t('completeness.basicHint')
        : t('fill.missing', { fields: missing.join(', ') })
  return (
    <span className={`badge completeness ${level}`} title={hint}>
      {level === 'needs_clarification' && <span aria-hidden="true">? </span>}
      {t(`completeness.${level}`)}
      {(level === 'partial' || level === 'needs_clarification') && <span className="visually-hidden">: {hint}</span>}
    </span>
  )
}
