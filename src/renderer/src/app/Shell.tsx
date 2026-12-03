import { useState } from 'react'
import type { Language } from '@contract/types'
import { ChatPage } from '@/pages/chat'
import { CompaniesPage, type CompaniesTab } from '@/pages/companies'
import { JobsPage, type JobsTab } from '@/pages/jobs'
import { ProfilePage } from '@/pages/profile'
import { SchedulePage } from '@/pages/schedule'
import { SearchPage } from '@/pages/search'
import { useAiActivity } from '@/entities/ai-activity'
import { RunningBadge, type BadgeTarget } from '@/widgets/running-badge'
import { SettingsDialog } from '@/widgets/settings-dialog'
import { SidebarAccount } from '@/widgets/sidebar-account'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { discardUnsavedChanges, hasUnsavedChanges } from '@/shared/lib'
import { ConfirmDialog, GearIcon } from '@/shared/ui'
import { SECTIONS, type SectionId } from './navigation'

/** Left menu with the account block at the bottom, the current page, the running-search badge and settings. */
export function Shell(props: { onLanguage(language: Language): void }) {
  const { t } = useI18n()
  const { demoMode } = useAppInfo()
  const aiRunning = useAiActivity() !== null
  const [section, setSection] = useState<SectionId>('search')
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Plan 7.4: Companies has a list tab and Preferences; Jobs has Found jobs, Dropped jobs and Preferences. The first
  // tab opens by default; the chosen tab is kept while you visit other sections.
  const [companiesTab, setCompaniesTab] = useState<CompaniesTab>('list')
  const [jobsTab, setJobsTab] = useState<JobsTab>('found')

  /** A navigation waiting for the answer to "leave without saving?" (plan 7.6). */
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)

  /**
   * Every way out of a section (menu, request badge, links between pages) comes here. Leaving a page with unsaved
   * changes asks first; the navigation runs only after "Leave without saving", which drops the draft.
   */
  function leaveTo(target: SectionId, go: () => void) {
    if (target !== section && hasUnsavedChanges(section)) setPendingLeave(() => go)
    else go()
  }

  // Every section is always available. The Stage 3.9 rule that switched off empty "Found jobs" and "Dropped jobs"
  // no longer applies after they became tabs of Jobs (plan 7.4 addendum): empty tabs say so themselves, and job
  // preferences, own ones included, can be added with no jobs at all.
  function open(id: SectionId) {
    leaveTo(id, () => setSection(id))
  }

  /** Opens a section at a given tab: the request badge and links between pages. */
  function openTarget(target: BadgeTarget) {
    leaveTo(target.section, () => {
      if (target.section === 'companies' && (target.tab === 'list' || target.tab === 'preferences'))
        setCompaniesTab(target.tab)
      if (target.section === 'jobs' && target.tab && target.tab !== 'list') setJobsTab(target.tab)
      setSection(target.section)
    })
  }

  return (
    // While the floating badge is shown, pages keep a strip free at the bottom so it covers nothing.
    <div className={aiRunning ? 'layout ai-running' : 'layout'}>
      <nav className="sidebar">
        <div className="brand-row">
          <span className="brand">Job Searcher</span>
          <button
            className="icon"
            title={t('settings.open')}
            aria-label={t('settings.open')}
            onClick={() => setSettingsOpen(true)}
          >
            <GearIcon />
          </button>
        </div>
        {demoMode && <div className="badge demo block">{t('app.demoBadge')}</div>}
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button className={section === s.id ? 'active' : ''} onClick={() => open(s.id)}>
                {t(s.label)}
              </button>
            </li>
          ))}
        </ul>
        <div className="sidebar-bottom">
          <SidebarAccount />
        </div>
      </nav>

      <main className="content">
        {/* Pages stay mounted so a running search or chat keeps its state when you switch. */}
        <div hidden={section !== 'search'}>
          <SearchPage onOpenJobs={(tab) => openTarget({ section: 'jobs', tab })} />
        </div>
        <div hidden={section !== 'jobs'} className="fill">
          <JobsPage tab={jobsTab} onTab={setJobsTab} />
        </div>
        <div hidden={section !== 'companies'} className="fill">
          <CompaniesPage tab={companiesTab} onTab={setCompaniesTab} />
        </div>
        <div hidden={section !== 'schedule'}>
          <SchedulePage />
        </div>
        <div hidden={section !== 'profile'}>
          <ProfilePage />
        </div>
        <div hidden={section !== 'chat'} className="fill">
          <ChatPage />
        </div>
      </main>

      <RunningBadge onOpen={openTarget} />
      {/* Plan 7.6 via the shared confirmation (7.7): Stay is the cancel action and has the focus. */}
      <ConfirmDialog
        open={pendingLeave !== null}
        title={t('leave.title')}
        description={<p className="small">{t('leave.text')}</p>}
        cancelLabel={t('leave.stay')}
        confirmLabel={t('leave.leave')}
        onClose={() => setPendingLeave(null)}
        onConfirm={() => {
          const go = pendingLeave
          setPendingLeave(null)
          discardUnsavedChanges(section)
          go?.()
        }}
      />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onLanguage={props.onLanguage} />
    </div>
  )
}
