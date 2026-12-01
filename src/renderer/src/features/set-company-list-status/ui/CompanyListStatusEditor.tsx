import { useState } from 'react'
import { COMPANY_LIST_STATUSES, isBlacklisted, type CompanyListStatus } from '@contract/search/request'
import type { CompanyRecord } from '@contract/types'
import { setCompanyListStatus } from '@/entities/company'
import { useI18n } from '@/shared/i18n'

/**
 * The company's entry on the status list. Only "rejected" and "excluded" are a blacklist;
 * this is separate from my interest rating.
 */
export function CompanyListStatusEditor(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<CompanyListStatus | null>(props.company.status)
  const [reason, setReason] = useState(props.company.reason)
  const dirty = status !== props.company.status || (status !== null && reason.trim() !== props.company.reason)

  function save() {
    setCompanyListStatus(props.company.id, status, reason).then(() => props.onResult(null), props.onResult)
  }

  return (
    <div className="list-status">
      <div className="row-fields">
        <label className="field">
          <span>{t('companies.listStatus')}</span>
          <select
            value={status ?? ''}
            onChange={(e) => setStatus((e.target.value || null) as CompanyListStatus | null)}
          >
            <option value="">{t('companyStatus.none')}</option>
            {COMPANY_LIST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`companyStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        {status !== null && (
          <label className="field">
            <span>{t('companies.listReason')}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
      </div>
      <small className="muted">
        {status === null ? t('companyStatus.noneHint') : t(`companyStatus.${status}Hint`)}
        {isBlacklisted(status) && ` ${t('companyStatus.blacklistHint')}`}
        {status === props.company.status && props.company.statusSource === 'jobs' && ` ${t('companyStatus.autoHint')}`}
      </small>
      <div className="toolbar">
        <button disabled={!dirty} onClick={save}>
          {t('companies.saveListStatus')}
        </button>
      </div>
    </div>
  )
}
