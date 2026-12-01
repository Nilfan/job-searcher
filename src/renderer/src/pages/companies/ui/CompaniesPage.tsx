import { useState } from 'react'
import type { CompanyRecord } from '@contract/types'
import { useCompanies } from '@/entities/company'
import { AddCompanyForm } from '@/features/add-company'
import { CompanyRatingStars } from '@/features/rate-company'
import { CompanyListStatusSelect } from '@/features/set-company-list-status'
import { translateError, useI18n } from '@/shared/i18n'
import { CompanyCard } from '@/widgets/company-card'

type Filter = 'all' | 'rated' | 'unrated' | 'listed'

const matches = (c: CompanyRecord, f: Filter) =>
  f === 'all' || (f === 'rated' ? c.rating !== null : f === 'unrated' ? c.rating === null : c.status !== null)

/** Company cards: add by name, rate 1–4, notes, status list, linked jobs. */
export function CompaniesPage() {
  const { t } = useI18n()
  const { companies, error: loadError } = useCompanies()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const error = actionError ?? loadError

  const q = query.trim().toLowerCase()
  const visible = companies.filter((c) => matches(c, filter) && (!q || c.name.toLowerCase().includes(q)))
  const current = companies.find((c) => c.id === selected) ?? null

  return (
    <div className="section wide">
      <h2>{t('companies.title')}</h2>
      <p className="muted">{t('companies.intro')}</p>

      <AddCompanyForm
        onAdded={(company) => {
          setQuery('')
          setFilter('all')
          setSelected(company.id)
        }}
      />

      <div className="toolbar">
        <div className="tabs">
          {(['all', 'rated', 'unrated', 'listed'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {t(`companies.filter.${f}`, { n: companies.filter((c) => matches(c, f)).length })}
            </button>
          ))}
        </div>
        <input
          className="search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('companies.searchPlaceholder')}
          aria-label={t('companies.searchPlaceholder')}
        />
      </div>

      {error ? <div className="error-box">{translateError(t, error)}</div> : null}
      {companies.length === 0 && <p className="muted">{t('companies.empty')}</p>}

      <div className="companies-layout">
        <div className="table-scroll">
          <table className="jobs-table companies-table">
            <thead>
              <tr>
                <th>{t('companies.colName')}</th>
                <th>{t('companyRating.title')}</th>
                <th>{t('companies.colList')}</th>
                <th>{t('companies.colJobs')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} className={c.id === selected ? 'row selected' : 'row'}>
                  <td>
                    <button className="link" aria-pressed={c.id === selected} onClick={() => setSelected(c.id)}>
                      {c.name}
                    </button>
                    {c.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
                  </td>
                  <td>
                    <CompanyRatingStars company={c} onResult={setActionError} />
                  </td>
                  <td>
                    <CompanyListStatusSelect company={c} onResult={setActionError} />
                  </td>
                  <td>{c.jobCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="company-detail">
          {current ? (
            <CompanyCard company={current} onResult={setActionError} />
          ) : (
            companies.length > 0 && <p className="muted">{t('companies.pick')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
