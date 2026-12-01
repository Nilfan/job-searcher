import { COMPANY_LIST_STATUSES, isBlacklisted, type CompanyListStatus } from '@contract/search/request'
import type { CompanyRecord } from '@contract/types'
import { setCompanyListStatus } from '@/entities/company'
import { useI18n } from '@/shared/i18n'

/**
 * The company's list status, changed right in a table row (saved at once; the reason can be added in the card).
 * "auto" marks a status set from the company's job statuses.
 */
export function CompanyListStatusSelect(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const c = props.company
  return (
    <span className="list-status-select">
      <select
        className={isBlacklisted(c.status) ? 'blacklisted' : undefined}
        aria-label={t('companies.listStatusFor', { company: c.name })}
        title={c.status ? t(`companyStatus.${c.status}Hint`) : t('companyStatus.noneHint')}
        value={c.status ?? ''}
        onChange={(e) =>
          setCompanyListStatus(c.id, (e.target.value || null) as CompanyListStatus | null, '').then(
            () => props.onResult(null),
            props.onResult
          )
        }
      >
        <option value="">{t('companyStatus.none')}</option>
        {COMPANY_LIST_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`companyStatus.${s}`)}
          </option>
        ))}
      </select>
      {c.statusSource === 'jobs' && (
        <span className="badge" title={t('companyStatus.autoHint')}>
          {t('companyStatus.auto')}
        </span>
      )}
    </span>
  )
}
