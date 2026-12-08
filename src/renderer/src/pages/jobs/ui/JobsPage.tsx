import { useEffect, useState } from 'react'
import type { JobRow } from '@contract/types'
import { jobListTab } from '@contract/search/job-import-constants'
import { rankJobs } from '@contract/search/assessment'
import { useJobFocus, useJobs } from '@/entities/job'
import { AddJobByUrl } from '@/features/add-job-by-url'
import { clearSalaryQueue, FillSalary, SalaryProgress, useSalaryQueue } from '@/features/fill-salary'
import { translateError, useI18n } from '@/shared/i18n'
import { DroppedJobsList } from '@/widgets/dropped-jobs'
import { JobsTable } from '@/widgets/jobs-table'
import { PreferenceCard } from '@/widgets/preference-card'
import { PageTitle, Tabs, tabId, tabPanelId } from '@/shared/ui'
import { useIncrementalList } from '@/shared/lib'

type Filter = 'all' | 'none' | 'applied' | 'interview' | 'rejected'
/** Plan 4.8: the status filter's entries, in this order. */
const FILTERS: readonly Filter[] = ['all', 'none', 'applied', 'interview', 'rejected']

/** Rows added to the list per batch while scrolling. */
const PAGE = 50

/**
 * The tabs of Jobs (plan 7.4 and its addendum, plan 7.14), in this order: found jobs, unsuitable jobs, closed and
 * non-existent jobs, jobs searches dropped, and the job preference profile built from the ratings. The three job
 * lists never overlap: a closed or non-existent job is under "Closed" even when it is also marked unsuitable.
 * "Dropped" is a different thing: jobs a search left out, not stored found jobs.
 */
export type JobsTab = 'found' | 'unsuitable' | 'closed' | 'dropped' | 'preferences'
type ListTab = Extract<JobsTab, 'found' | 'unsuitable' | 'closed'>
const LIST_TABS: readonly JobsTab[] = ['found', 'unsuitable', 'closed']
const isListTab = (tab: JobsTab): tab is ListTab => LIST_TABS.includes(tab)

/** Which job list a found job belongs to. */
const groupOf = (j: JobRow): ListTab => jobListTab(j)

/**
 * Jobs: found jobs with statuses and dates, unsuitable and closed jobs in tabs of their own, dropped jobs with the
 * reason and "add to Found jobs", and job preferences. All tabs stay mounted, so switching keeps filters, opened
 * rows and running work; the salary lookup queue lives outside the page and survives every switch.
 */
export function JobsPage(props: {
  tab: JobsTab
  onTab(tab: JobsTab): void
  /** About me, to add what adding a job by URL needs (a resume, a country). */
  onOpenProfile(): void
}) {
  const { t } = useI18n()
  const { jobs, error: loadError } = useJobs()
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<'newest' | 'best'>('newest')
  /** Plan 7.14: jobs queued for the salary lookup; independent of stars, validity and statuses. */
  const queue = useSalaryQueue()
  /** Error of the last status or date change made here. */
  const [actionError, setActionError] = useState<unknown>(null)
  const error = actionError ?? loadError

  /** The job list shown: the current tab, or the last list tab while Dropped or Preferences is open. */
  const [lastList, setLastList] = useState<ListTab>('found')
  const listTab = isListTab(props.tab) ? props.tab : lastList
  if (isListTab(props.tab) && props.tab !== lastList) setLastList(props.tab)

  const counts = { found: 0, unsuitable: 0, closed: 0 }
  for (const j of jobs) counts[groupOf(j)]++
  const pool = jobs.filter((j) => groupOf(j) === listTab)
  // In "Unsuitable" every job has that status, so the status filter is not shown or applied there.
  const statusFilter = listTab === 'unsuitable' ? 'all' : filter
  const matches = (j: JobRow, f: Filter) => f === 'all' || (f === 'none' ? j.status === null : j.status === f)
  const filtered = pool.filter((j) => matches(j, statusFilter))
  // Stage 8: "Best match" orders by rule fit, then the model's interest estimate, then confirmation.
  const visible = sort === 'best' ? rankJobs(filtered) : filtered

  /**
   * Plan 4.8: a request to show one job (e.g. right after adding it by URL): its own tab, and the status filter set
   * to "All" only when it would hide that job, a change the user sees in the filter. The row is then opened.
   */
  const focus = useJobFocus()
  const [reveal, setReveal] = useState<{ id: number; seq: number } | null>(null)
  useEffect(() => {
    if (!focus) return
    const job = jobs.find((j) => j.id === focus.id)
    if (!job) return
    const tab = groupOf(job)
    if (props.tab !== tab) props.onTab(tab)
    if (tab !== 'unsuitable' && !matches(job, filter)) setFilter('all')
    setReveal(focus)
    // Once per request; the list is already loaded when a job is added.
  }, [focus?.seq])
  const revealAt = reveal ? visible.findIndex((j) => j.id === reveal.id) + 1 : 0
  const list = useIncrementalList(visible, PAGE, `${listTab}|${statusFilter}|${sort}`, revealAt)
  // Only jobs that still exist count (a job may be deleted in another window).
  const queuedIds = jobs.filter((j) => queue.has(j.id)).map((j) => j.id)
  /** Plan 4.8: counted over the current tab's jobs before the status filter; zero counts are shown too. */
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
          { id: 'found', label: t('jobs.tab.found', { n: counts.found }) },
          { id: 'unsuitable', label: t('jobs.tab.unsuitable', { n: counts.unsuitable }) },
          { id: 'closed', label: t('jobs.tab.closed', { n: counts.closed }) },
          { id: 'dropped', label: t('dropped.title') },
          { id: 'preferences', label: t('tabs.preferences') }
        ]}
        value={props.tab}
        onChange={props.onTab}
      />

      <div
        className="tab-panel"
        role="tabpanel"
        id={tabPanelId('jobs', listTab)}
        aria-labelledby={tabId('jobs', listTab)}
        hidden={!isListTab(props.tab)}
      >
        {/* Plan 4.8: adding one job by its URL comes first, then the list's own tools. */}
        <div className="toolbar jobs-toolbar">
          <AddJobByUrl onOpenProfile={props.onOpenProfile} />
          {listTab !== 'unsuitable' && (
            <label className="field inline status-filter">
              <span>{t('jobs.filterLabel')}</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                {FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {label(f)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <select
            aria-label={t('jobs.sort.label')}
            value={sort}
            onChange={(e) => setSort(e.target.value === 'best' ? 'best' : 'newest')}
          >
            <option value="newest">{t('jobs.sort.newest')}</option>
            <option value="best">{t('jobs.sort.best')}</option>
          </select>
          {/* Plan 7.14: the salary lookup queue, filled from the rows; it is the same on every job tab. Always shown,
              so it is easy to find; the button is disabled until a job is queued. */}
          <div className="selection-actions">
            <span className={`small${queuedIds.length === 0 ? ' muted' : ''}`} aria-live="polite">
              {t('salaryQueue.count', { n: queuedIds.length })}
            </span>
            <button className="link" disabled={queuedIds.length === 0} onClick={() => clearSalaryQueue()}>
              {t('salaryQueue.clear')}
            </button>
            <FillSalary ids={queuedIds} />
          </div>
        </div>

        <SalaryProgress />

        {error ? <div className="error-box">{translateError(t, error)}</div> : null}
        {jobs.length === 0 && <p className="muted">{t('jobs.empty')}</p>}
        {jobs.length > 0 && pool.length === 0 && <p className="muted">{t(`jobs.emptyTab.${listTab}`)}</p>}
        {pool.length > 0 && visible.length === 0 && <p className="muted">{t('jobs.noneForFilter')}</p>}

        {visible.length > 0 && (
          <div className="list-scroll jobs-scroll" ref={list.rootRef}>
            <JobsTable
              jobs={list.shown}
              reveal={reveal}
              showDates
              onResult={setActionError}
              salaryQueue
              footer={
                list.hasMore && (
                  <tr ref={list.sentinelRef} className="list-sentinel">
                    <td colSpan={5} className="muted small">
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
