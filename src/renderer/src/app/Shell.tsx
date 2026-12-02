import { useEffect, useState } from 'react'
import type { Language } from '@contract/types'
import { ChatPage } from '@/pages/chat'
import { CompaniesPage } from '@/pages/companies'
import { DroppedPage } from '@/pages/dropped'
import { PreferencesPage } from '@/pages/preferences'
import { JobsPage } from '@/pages/jobs'
import { ProfilePage } from '@/pages/profile'
import { SchedulePage } from '@/pages/schedule'
import { SearchPage } from '@/pages/search'
import { useAiActivity } from '@/entities/ai-activity'
import { RunningBadge } from '@/widgets/running-badge'
import { SettingsDialog } from '@/widgets/settings-dialog'
import { useDataSummary } from '@/features/clear-data'
import { SidebarAccount } from '@/widgets/sidebar-account'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { GearIcon } from '@/shared/ui'
import { SECTIONS, type SectionId } from './navigation'

/** Left menu with the account block at the bottom, the current page, the running-search badge and settings. */
export function Shell(props: { onLanguage(language: Language): void }) {
  const { t } = useI18n()
  const { demoMode } = useAppInfo()
  const aiRunning = useAiActivity() !== null
  const [section, setSection] = useState<SectionId>('search')
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** Why the app left a section that became empty. */
  const [notice, setNotice] = useState<string | null>(null)

  // Stage 3.9: "Found jobs" and "Dropped jobs" are available only when the database has such records (not the
  // table filters). Counts come from the main process and follow searches, clears, deletes and restores.
  const summary = useDataSummary()
  const empty: Partial<Record<SectionId, boolean>> = summary
    ? { jobs: summary.jobs.total === 0, dropped: summary.dropped.total === 0 }
    : {}
  useEffect(() => {
    if (empty[section]) {
      setNotice(t(section === 'jobs' ? 'nav.jobsEmptyMoved' : 'nav.droppedEmptyMoved'))
      setSection('search')
    }
  }, [empty.jobs, empty.dropped, section, t])

  function open(id: SectionId) {
    if (empty[id]) return
    setNotice(null)
    setSection(id)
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
            const off = empty[s.id] === true
            return (
              <li key={s.id}>
                {/* aria-disabled keeps it focusable, so the hint can be read; a click does nothing. */}
                <button
                  className={`${section === s.id ? 'active' : ''}${off ? ' nav-off' : ''}`}
                  aria-disabled={off || undefined}
                  title={off ? t(s.id === 'jobs' ? 'nav.jobsEmpty' : 'nav.droppedEmpty') : undefined}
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
        {notice && (
          <div className="info-box nav-notice" role="status">
            <span>{notice}</span>
            <button className="link small" onClick={() => setNotice(null)}>
              {t('nav.noticeClose')}
            </button>
          </div>
        )}
        {/* Pages stay mounted so a running search or chat keeps its state when you switch. */}
        <div hidden={section !== 'search'}>
          <SearchPage />
        </div>
        <div hidden={section !== 'jobs'} className="fill">
          <JobsPage />
        </div>
        <div hidden={section !== 'companies'} className="fill">
          <CompaniesPage />
        </div>
        <div hidden={section !== 'preferences'}>
          <PreferencesPage />
        </div>
        <div hidden={section !== 'dropped'}>
          <DroppedPage />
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

      <RunningBadge onOpen={open} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onLanguage={props.onLanguage} />
    </div>
  )
}
