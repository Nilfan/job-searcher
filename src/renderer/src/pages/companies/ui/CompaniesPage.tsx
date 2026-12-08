import { useEffect, useState } from 'react'
import { needsClarification } from '@contract/search/company-info-constants'
import { COMPANY_LIST_STATUSES, type CompanyListStatus } from '@contract/search/request'
import type { CompanyRecord } from '@contract/types'
import { CompletenessBadge, useCompanies, useCompanyFocus } from '@/entities/company'
import { AddCompanyForm } from '@/features/add-company'
import {
  clearFillSelection,
  FillBasicInfo,
  FillProgress,
  setFillSelected,
  useFillSelection
} from '@/features/fill-company-info'
import { CompanyRatingStars } from '@/features/rate-company'
import { CompanyListStatusSelect } from '@/features/set-company-list-status'
import { translateError, useI18n } from '@/shared/i18n'
import { useIncrementalList } from '@/shared/lib'
import { CompanyCard, CompanyCardSkeleton } from '@/widgets/company-card'
import { PreferenceCard } from '@/widgets/preference-card'
import { FieldInfo, PageTitle, Tabs, tabId, tabPanelId } from '@/shared/ui'

/**
 * "watched": kept by a search for watching (Stage 8): fitting, but without a matching open role.
 * "clarify": the last lookup found several organisations with the name and none was picked (plan 7.17).
 */
type Filter = 'all' | 'rated' | 'unrated' | 'watched' | 'clarify'

/** Clicks on these inside a row do their own thing and do not open the company. */
const ROW_CONTROLS = 'input, select, textarea, button, a, label, .stars-wrap'

/** Rows added to the list per batch while scrolling. */
const PAGE = 50

const matches = (c: CompanyRecord, f: Filter) =>
  f === 'all' ||
  (f === 'rated'
    ? c.rating !== null
    : f === 'unrated'
      ? c.rating === null
      : f === 'clarify'
        ? needsClarification(c)
        : c.watch !== null)

/** The page's two tabs (plan 7.4): the company list, and the company preference profile built from it. */
export type CompaniesTab = 'list' | 'preferences'

/**
 * Company cards: add by name, rate 1–4, notes, status list, linked jobs; on the second tab, company preferences.
 * Both tabs stay mounted, so switching keeps filters, ticked rows, the open card and running work.
 */
export function CompaniesPage(props: { tab: CompaniesTab; onTab(tab: CompaniesTab): void }) {
  const { t } = useI18n()
  const { companies, error: loadError } = useCompanies()
  const [filter, setFilter] = useState<Filter>('all')
  /** Status filter, in the same order as everywhere else (plan 3.10); null = any status. */
  const [statusFilter, setStatusFilter] = useState<CompanyListStatus | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  /**
   * Rows ticked for a group action; independent of stars and list statuses. Shared with the card's "Queue basic
   * info" button (plan 7.14).
   */
  const checked = useFillSelection()
  const [actionError, setActionError] = useState<unknown>(null)
  const error = actionError ?? loadError

  // Plan 8.1: another page asked to show a company: clear the filters so its row is listed, select it (its card
  // opens on the right) and bring the row into view.
  const focus = useCompanyFocus()
  useEffect(() => {
    if (!focus) return
    setQuery('')
    setFilter('all')
    setStatusFilter(null)
    setSelected(focus.id)
    requestAnimationFrame(() =>
      document.querySelector(`.companies-table tr[data-company-id="${focus.id}"]`)?.scrollIntoView({ block: 'nearest' })
    )
  }, [focus?.seq])

  const q = query.trim().toLowerCase()
  const visible = companies.filter(
    (c) =>
      matches(c, filter) &&
      (statusFilter === null || c.status === statusFilter) &&
      (!q || c.name.toLowerCase().includes(q))
  )
  const current = companies.find((c) => c.id === selected) ?? null
  const list = useIncrementalList(visible, PAGE, `${filter}|${statusFilter ?? ''}|${q}`)
  // Only companies that still exist count (a card may disappear in another window).
  const checkedIds = companies.filter((c) => checked.has(c.id)).map((c) => c.id)
  const allVisibleChecked = visible.length > 0 && visible.every((c) => checked.has(c.id))
  const toggle = (id: number, on: boolean) => setFillSelected([id], on)
  const toggleVisible = (on: boolean) =>
    setFillSelected(
      visible.map((c) => c.id),
      on
    )

  return (
    <div className="section wide list-page companies-page">
      <PageTitle title={t('companies.title')} info={t('companies.intro')} infoLabel={t('page.about')} />
      <Tabs
        label={t('tabs.label.companies')}
        idPrefix="companies"
        tabs={[
          { id: 'list', label: t('nav.companies') },
          { id: 'preferences', label: t('tabs.preferences'), info: t('prefs.tabTip.company') }
        ]}
        value={props.tab}
        onChange={props.onTab}
      />

      <div
        className="tab-panel"
        role="tabpanel"
        id={tabPanelId('companies', 'list')}
        aria-labelledby={tabId('companies', 'list')}
        hidden={props.tab !== 'list'}
      >
        {/* Add a company on the left; group actions for the ticked rows on the right. */}
        <div className="companies-head">
          <AddCompanyForm
            onAdded={(company) => {
              setQuery('')
              setFilter('all')
              setStatusFilter(null)
              setSelected(company.id)
            }}
          />
          {/* Always shown, so the group action is easy to find; disabled until a row is ticked. */}
          <div className="selection-actions">
            <span className={`small${checkedIds.length === 0 ? ' muted' : ''}`} aria-live="polite">
              {t('companies.selected', { n: checkedIds.length })}
            </span>
            <button className="link" disabled={checkedIds.length === 0} onClick={() => clearFillSelection()}>
              {t('companies.clearSelection')}
            </button>
            <FillBasicInfo ids={checkedIds} />
          </div>
        </div>

        <div className="toolbar">
          <div className="tabs">
            {/* "Needs clarification" is offered only while some company needs it (or it is the current filter). */}
            {(['all', 'rated', 'unrated', 'watched', 'clarify'] as Filter[])
              .filter((f) => f !== 'clarify' || filter === 'clarify' || companies.some((c) => needsClarification(c)))
              .map((f) => (
                <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                  {t(`companies.filter.${f}`, { n: companies.filter((c) => matches(c, f)).length })}
                </button>
              ))}
          </div>
          <select
            aria-label={t('companies.filterStatus')}
            value={statusFilter ?? ''}
            onChange={(e) => setStatusFilter((e.target.value || null) as CompanyListStatus | null)}
          >
            <option value="">{t('companies.filterStatusAny')}</option>
            {COMPANY_LIST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`companyStatus.${s}`)} ({companies.filter((c) => c.status === s).length})
              </option>
            ))}
          </select>
          <input
            className="search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('companies.searchPlaceholder')}
            aria-label={t('companies.searchPlaceholder')}
          />
        </div>

        <FillProgress onOpenPreferences={() => props.onTab('preferences')} />

        {error ? <div className="error-box">{translateError(t, error)}</div> : null}
        {companies.length === 0 && <p className="muted">{t('companies.empty')}</p>}

        <div className="companies-layout">
          <div className="table-scroll list-scroll" ref={list.rootRef}>
            <table className="jobs-table companies-table">
              <thead>
                <tr>
                  <th className="check-col">
                    <input
                      type="checkbox"
                      checked={allVisibleChecked}
                      disabled={visible.length === 0}
                      onChange={(e) => toggleVisible(e.target.checked)}
                      aria-label={t('companies.selectAll')}
                      title={t('companies.selectAll')}
                    />
                  </th>
                  <th className="name-col">{t('companies.colName')}</th>
                  <th>{t('companyRating.title')}</th>
                  <th>{t('companies.colList')}</th>
                  <th className="completeness-col">{t('companies.colCompleteness')}</th>
                  <th>{t('companies.colJobs')}</th>
                </tr>
              </thead>
              <tbody>
                {list.shown.map((c) => (
                  <tr
                    key={c.id}
                    data-company-id={c.id}
                    className={c.id === selected ? 'row selected' : 'row'}
                    onClick={(e) => {
                      // The row opens the company, except clicks on its own controls (checkbox, stars, status).
                      if (!(e.target as HTMLElement).closest(ROW_CONTROLS)) setSelected(c.id)
                    }}
                  >
                    <td className="check-col">
                      <input
                        type="checkbox"
                        checked={checked.has(c.id)}
                        onChange={(e) => toggle(c.id, e.target.checked)}
                        aria-label={t('companies.selectOne', { name: c.name })}
                      />
                    </td>
                    <td>
                      {/* Plan 7.17: marks sit right of the name, or wrap under it when the column is narrow. */}
                      <div className="company-name-cell">
                        <button
                          className="link company-name"
                          title={c.name}
                          aria-pressed={c.id === selected}
                          onClick={() => setSelected(c.id)}
                        >
                          {c.name}
                        </button>
                        {c.isDemo && <span className="badge demo">{t('badge.demo')}</span>}
                        {/* Shown here only while the completeness column is hidden (a narrow list). */}
                        {needsClarification(c) && (
                          <span className="name-clarify">
                            <CompletenessBadge company={c} />
                          </span>
                        )}
                        {c.watch && (
                          <span className="watch-mark">
                            <span className="badge watch">{t('companies.watching')}</span>
                            <FieldInfo field={t('companies.watching')} text={t('companies.watchingInfo')} />
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <CompanyRatingStars company={c} onResult={setActionError} />
                    </td>
                    <td>
                      <CompanyListStatusSelect company={c} onResult={setActionError} />
                    </td>
                    <td className="completeness-col">
                      <CompletenessBadge company={c} />
                    </td>
                    <td>{c.jobCount}</td>
                  </tr>
                ))}
                {list.hasMore && (
                  <tr ref={list.sentinelRef} className="list-sentinel">
                    <td colSpan={6} className="muted small">
                      {t('companies.loadingMore', { shown: list.shown.length, n: visible.length })}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className={current ? 'company-detail' : 'company-detail empty'}>
            {current ? (
              <CompanyCard company={current} onResult={setActionError} />
            ) : (
              companies.length > 0 && <CompanyCardSkeleton />
            )}
          </div>
        </div>
      </div>

      <div
        className="tab-panel tab-scroll"
        role="tabpanel"
        id={tabPanelId('companies', 'preferences')}
        aria-labelledby={tabId('companies', 'preferences')}
        hidden={props.tab !== 'preferences'}
      >
        <PreferenceCard kind="company" onOpenList={() => props.onTab('list')} />
      </div>
    </div>
  )
}
