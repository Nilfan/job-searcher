import { useState } from 'react'
import type { Language } from '@contract/types'
import { ChatPage } from '@/pages/chat'
import { CompaniesPage } from '@/pages/companies'
import { DroppedPage } from '@/pages/dropped'
import { PreferencesPage } from '@/pages/preferences'
import { JobsPage } from '@/pages/jobs'
import { ProfilePage } from '@/pages/profile'
import { SchedulePage } from '@/pages/schedule'
import { SearchPage } from '@/pages/search'
import { RunningBadge } from '@/widgets/running-badge'
import { SettingsDialog } from '@/widgets/settings-dialog'
import { SidebarAccount } from '@/widgets/sidebar-account'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { GearIcon } from '@/shared/ui'
import { SECTIONS, type SectionId } from './navigation'

/** Left menu with the account block at the bottom, the current page, the running-search badge and settings. */
export function Shell(props: { onLanguage(language: Language): void }) {
  const { t } = useI18n()
  const { demoMode } = useAppInfo()
  const [section, setSection] = useState<SectionId>('search')
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <div className="layout">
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
              <button className={section === s.id ? 'active' : ''} onClick={() => setSection(s.id)}>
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

      <RunningBadge onOpen={setSection} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onLanguage={props.onLanguage} />
    </div>
  )
}
