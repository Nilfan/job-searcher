import { useState } from 'react'
import type { JobRow } from '@contract/types'
import { DEAD_VALIDITY } from '@contract/search/feedback'
import { rankJobs } from '@contract/search/assessment'
import { useJobs } from '@/entities/job'
import { FillSalary, SalaryProgress } from '@/features/fill-salary'
import { translateError, useI18n } from '@/shared/i18n'
import { DroppedJobsList } from '@/widgets/dropped-jobs'
import { JobsTable } from '@/widgets/jobs-table'
import { PreferenceCard } from '@/widgets/preference-card'
import { PageTitle, Tabs, tabId, tabPanelId } from '@/shared/ui'
import { useIncrementalList } from '@/shared/lib'

type Filter = 'all' | 'none' | 'applied' | 'interview' | 'rejected'

/** Rows added to the list per batch while scrolling. */
const PAGE = 50

/**
 * The tabs of Jobs (plan 7.4 and its addendum), in this order: found jobs, jobs searches dropped, and the job
 * preference profile built from the ratings.
 */
export type JobsTab = 'found' | 'dropped' | 'preferences'

/**
 * Jobs: found jobs with statuses and dates, dropped jobs with the reason and "add to Found jobs", and job
 * preferences. All tabs stay mounted, so switching keeps filters, opened rows and running work.
 */
export function JobsPage(props: { tab: JobsTab; onTab(tab: JobsTab): void }) {
  const { t } = useI18n()
  const { jobs, error: loadError } = useJobs()
  const [filter, setFilter] = useState<Filter>('all')
  /** Unsuitable jobs are hidden by default; this is separate from the status filter. */
  const [showUnsuitable, setShowUnsuitable] = useState(false)
  /** Closed and non-existent jobs are hidden by default too (their validity, not the application status). */
  const [showDead, setShowDead] = useState(false)
  const [sort, setSort] = useState<'newest' | 'best'>('newest')
  /** Stage 7: rows ticked for a group action (expected salary); independent of stars, validity and statuses. */
  const [checked, setChecked] = useState<Set<number>>(new Set())
  /** Error of the last status or date change made here. */
  const [actionError, setActionError] = useState<unknown>(null)
  const error = actionError ?? loadError

  const isDead = (j: JobRow) => (DEAD_VALIDITY as readonly string[]).includes(j.validity)
  const unsuitable = jobs.filter((j) => j.status === 'not_suitable').length
  const dead = jobs.filter(isDead).length
  const pool = jobs.filter((j) => (showUnsuitable || j.status !== 'not_suitable') && (showDead || !isDead(j)))
  const matches = (j: JobRow, f: Filter) => f === 'all' || (f === 'none' ? j.status === null : j.status === f)
  const filtered = pool.filter((j) => matches(j, filter))
  // Stage 8: "Best match" orders by rule fit, then the model's interest estimate, then confirmation.
  const visible = sort === 'best' ? rankJobs(filtered) : filtered
  const list = useIncrementalList(visible, PAGE, `${filter}|${showUnsuitable}|${showDead}|${sort}`)
  // Only jobs that still exist count (a job may be deleted in another window).
  const checkedIds = jobs.filter((j) => checked.has(j.id)).map((j) => j.id)
  const allVisibleChecked = visible.length > 0 && visible.every((j) => checked.has(j.id))
  const toggle = (id: number, on: boolean) =>
    setChecked((cur) => {
      const next = new Set(cur)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const toggleVisible = (on: boolean) =>
    setChecked((cur) => {
      const next = new Set(cur)
      for (const j of visible) on ? next.add(j.id) : next.delete(j.id)
      return next
    })
  const label = (f: Filter) => {
    const n = pool.filter((j) => matches(j, f)).length
    if (f === 'all') return t('jobs.filterAll', { n })
    if (f === 'none') return t('jobs.filterNone', { n })
    return `${t(`status.${f}`)} (${n})`
  }

  return (
    <div className="section wide list-page">
      <PageTitle title={t('jobs.title')} info={t('jobs.intro')} infoLabel={t('page.about')} />
      <Tabs
        label={t('tabs.label.jobs')}
        idPrefix="jobs"
        tabs={[
          { id: 'found', label: t('jobs.tab.found') },
          { id: 'dropped', label: t('dropped.title') },
          { id: 'preferences', label: t('tabs.preferences') }
        ]}
        value={props.tab}
        onChange={props.onTab}
      />

      <div
        className="tab-panel"
        role="tabpanel"
        id={tabPanelId('jobs', 'found')}
        aria-labelledby={tabId('jobs', 'found')}
        hidden={props.tab !== 'found'}
      >
        <div className="toolbar">
          <div className="tabs">
            {(['all', 'none', 'applied', 'interview', 'rejected'] as Filter[]).map((f) => (
              <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                {label(f)}
              </button>
            ))}
          </div>
          <select
            aria-label={t('jobs.sort.label')}
            value={sort}
            onChange={(e) => setSort(e.target.value === 'best' ? 'best' : 'newest')}
          >
            <option value="newest">{t('jobs.sort.newest')}</option>
            <option value="best">{t('jobs.sort.best')}</option>
          </select>
          <label className="checkbox">
            <input type="checkbox" checked={showUnsuitable} onChange={(e) => setShowUnsuitable(e.target.checked)} />
            {t('jobs.showUnsuitable', { n: unsuitable })}
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={showDead} onChange={(e) => setShowDead(e.target.checked)} />
            {t('jobs.showDead', { n: dead })}
          </label>
          {/* Stage 7: group action for the ticked rows, right of the filters. Always shown, so it is easy to find;
              disabled until a row is ticked. */}
          <div className="selection-actions">
            <span className={`small${checkedIds.length === 0 ? ' muted' : ''}`} aria-live="polite">
              {t('jobs.selected', { n: checkedIds.length })}
            </span>
            <button className="link" disabled={checkedIds.length === 0} onClick={() => setChecked(new Set())}>
              {t('jobs.clearSelection')}
            </button>
            <FillSalary ids={checkedIds} />
          </div>
        </div>

        <SalaryProgress />

        {error ? <div className="error-box">{translateError(t, error)}</div> : null}
        {jobs.length === 0 && <p className="muted">{t('jobs.empty')}</p>}
        {jobs.length > 0 && pool.length === 0 && <p className="muted">{t('jobs.allHidden')}</p>}

        {visible.length > 0 && (
          <div className="list-scroll jobs-scroll" ref={list.rootRef}>
            <JobsTable
              jobs={list.shown}
              showDates
              onResult={setActionError}
              selection={{
                checked,
                onToggle: toggle,
                allChecked: allVisibleChecked,
                onToggleAll: toggleVisible
              }}
              footer={
                list.hasMore && (
                  <tr ref={list.sentinelRef} className="list-sentinel">
                    <td colSpan={6} className="muted small">
                      {t('companies.loadingMore', { shown: list.shown.length, n: visible.length })}
                    </td>
                  </tr>
                )
              }
            />
          </div>
        )}
      </div>

      <div
        className="tab-panel tab-scroll"
        role="tabpanel"
        id={tabPanelId('jobs', 'dropped')}
        aria-labelledby={tabId('jobs', 'dropped')}
        hidden={props.tab !== 'dropped'}
      >
        <DroppedJobsList onOpenFound={() => props.onTab('found')} />
      </div>

      <div
        className="tab-panel tab-scroll"
        role="tabpanel"
        id={tabPanelId('jobs', 'preferences')}
        aria-labelledby={tabId('jobs', 'preferences')}
        hidden={props.tab !== 'preferences'}
      >
        <PreferenceCard kind="job" />
      </div>
    </div>
  )
}
