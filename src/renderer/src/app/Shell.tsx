import { useState } from 'react'
import type { Language } from '@contract/types'
import { ChatPage } from '@/pages/chat'
import { CompaniesPage, type CompaniesTab } from '@/pages/companies'
import { JobsPage, type JobsTab } from '@/pages/jobs'
import { ProfilePage, revealProfileBlock } from '@/pages/profile'
import { SchedulePage } from '@/pages/schedule'
import { SearchPage } from '@/pages/search'
import { useAiActivity } from '@/entities/ai-activity'
import { useDroppedJobs } from '@/entities/dropped-job'
import { useJobs } from '@/entities/job'
import { RunningBadge, type BadgeTarget } from '@/widgets/running-badge'
import { SettingsDialog } from '@/widgets/settings-dialog'
import { SidebarAccount } from '@/widgets/sidebar-account'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { discardUnsavedChanges, hasUnsavedChanges } from '@/shared/lib'
import { ConfirmDialog, GearIcon } from '@/shared/ui'
import { SECTIONS, UNAVAILABLE_SECTIONS, type SectionId } from './navigation'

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

  // Plan 4.7 (replaces "Jobs is always available" of 3.9/7.4): the Jobs menu item is disabled while the database
  // holds neither found nor dropped jobs; table filters do not count. Links to Jobs → Preferences (openTarget)
  // still work without jobs, and an open Jobs page is not closed when the last job goes.
  const { jobs } = useJobs()
  const dropped = useDroppedJobs()
  const hasJobs = jobs.length > 0 || dropped.length > 0
  function open(id: SectionId) {
    leaveTo(id, () => setSection(id))
  }

  /** Opens a section at a given tab: the request badge and links between pages. */
  function openTarget(target: BadgeTarget, then?: () => void) {
    leaveTo(target.section, () => {
      if (target.section === 'companies' && (target.tab === 'list' || target.tab === 'preferences'))
        setCompaniesTab(target.tab)
      if (target.section === 'jobs' && target.tab && target.tab !== 'list') setJobsTab(target.tab)
      setSection(target.section)
      then?.()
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
          {SECTIONS.map((s) => {
            const unavailable = UNAVAILABLE_SECTIONS[s.id]
            const noJobs = s.id === 'jobs' && !hasJobs
            return (
              <li key={s.id}>
                <button
                  className={section === s.id ? 'active' : ''}
                  disabled={noJobs || Boolean(unavailable)}
                  title={unavailable ? t(unavailable) : noJobs ? t('nav.noJobs') : undefined}
                  onClick={() => open(s.id)}
                >
                  {t(s.label)}
                </button>
              </li>
            )
          })}
        </ul>
        <div className="sidebar-bottom">
          <SidebarAccount />
        </div>
      </nav>

      <main className="content">
        {/* Pages stay mounted so a running search or chat keeps its state when you switch. */}
        <div hidden={section !== 'search'}>
          <SearchPage
            onOpenJobs={(tab) => openTarget({ section: 'jobs', tab })}
            onOpenCompanies={() => openTarget({ section: 'companies', tab: 'list' })}
            onOpenPreferences={(kind) =>
              openTarget({ section: kind === 'company' ? 'companies' : 'jobs', tab: 'preferences' })
            }
            onOpenProfile={(part) =>
              openTarget({ section: 'profile' }, () => {
                // To the resume block when asked (plan 4.7), once About me is shown.
                if (part === 'resume') {
                  // Plan 7.10: the resume block may be collapsed; open it first, then focus inside it.
                  revealProfileBlock('resume')
                  requestAnimationFrame(() => {
                    // The text field when it is shown, otherwise the card's first action (upload or write).
                    const card = document.getElementById('profile-resume-card')
                    card?.scrollIntoView({ block: 'start' })
                    ;(document.getElementById('profile-resume') ?? card?.querySelector('button'))?.focus()
                  })
                } else if (part === 'summary') {
                  // Plan 9.1: to the resume summary (from the search dialog): its text, else "Create summary".
                  revealProfileBlock('resume')
                  requestAnimationFrame(() => {
                    const card = document.getElementById('profile-summary-card')
                    card?.scrollIntoView({ block: 'start' })
                    ;(document.getElementById('profile-summary') ?? card?.querySelector('button'))?.focus()
                  })
                }
              })
            }
          />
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
