import { useState } from 'react'
import { COMPANY_LIST_STATUSES, isBlacklisted, type CompanyListStatus } from '@contract/search/request'
import type { CompanyRecord } from '@contract/types'
import { setCompanyListStatus, setCompanyNameAmbiguous } from '@/entities/company'
import { useI18n } from '@/shared/i18n'

/**
 * The company's status (Known → Applied → Interview → Rejected me → Excluded, plan 3.10), what it means for repeat
 * searches, and the separate "ambiguous name" mark. No reason is asked; a reason saved before 3.10 is shown as
 * history only. Separate from my interest rating and note.
 */
export function CompanyListStatusEditor(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const c = props.company
  const [status, setStatus] = useState<CompanyListStatus>(c.status)

  function save() {
    setCompanyListStatus(c.id, status).then(() => props.onResult(null), props.onResult)
  }

  return (
    <div className="list-status">
      <div className="row-fields">
        <label className="field">
          <span>{t('companies.listStatus')}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as CompanyListStatus)}>
            {COMPANY_LIST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`companyStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small className="muted">
        {t(`companyStatus.${status}Hint`)}{' '}
        {t(isBlacklisted(status) ? 'companyStatus.blacklistHint' : 'companyStatus.notBanHint')}
        {status === c.status && c.statusSource === 'jobs' && ` ${t('companyStatus.autoHint')}`}
      </small>
      <div className="toolbar">
        <button disabled={status === c.status} onClick={save}>
          {t('companies.saveListStatus')}
        </button>
      </div>
      <details className="small">
        <summary>{t('companyStatus.searchEffectTitle')}</summary>
        <ul className="muted">
          {COMPANY_LIST_STATUSES.map((s) => (
            <li key={s}>
              <strong>{t(`companyStatus.${s}`)}</strong> — {t(`companyStatus.${s}Hint`)}{' '}
              {t(isBlacklisted(s) ? 'companyStatus.blacklistHint' : 'companyStatus.notBanHint')}
            </li>
          ))}
        </ul>
        <p className="muted">{t('companyStatus.orderHint')}</p>
      </details>
      <label className="checkbox small">
        <input
          type="checkbox"
          checked={c.nameAmbiguous}
          onChange={(e) =>
            setCompanyNameAmbiguous(c.id, e.target.checked).then(() => props.onResult(null), props.onResult)
          }
        />
        {t('companies.nameAmbiguous')}
      </label>
      {c.legacyReason && <p className="small muted">{t('companies.legacyReason', { reason: c.legacyReason })}</p>}
    </div>
  )
}
