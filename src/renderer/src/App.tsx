import { useCallback, useEffect, useState } from 'react'
import type { AuthStatus, ChatSettings, Language, ModelInfo } from '../../shared/types'
import { SettingsDialog } from './components/SettingsDialog'
import { I18nProvider, translateError, useI18n, type MessageKey } from './i18n'
import { ChatSection } from './sections/ChatSection'
import { JobsSection } from './sections/JobsSection'
import { RunningBadge } from './components/RunningBadge'
import { SidebarAccount } from './components/SidebarAccount'
import { DroppedSection } from './sections/DroppedSection'
import { ProfileSection } from './sections/ProfileSection'
import { ScheduleSection } from './sections/ScheduleSection'
import { SearchSection } from './sections/SearchSection'

type SectionId = 'search' | 'jobs' | 'dropped' | 'schedule' | 'profile' | 'chat'

const SECTIONS: { id: SectionId; label: MessageKey }[] = [
  { id: 'search', label: 'nav.search' },
  { id: 'jobs', label: 'nav.jobs' },
  { id: 'dropped', label: 'nav.dropped' },
  { id: 'schedule', label: 'nav.schedule' },
  { id: 'profile', label: 'nav.profile' },
  { id: 'chat', label: 'nav.chat' }
]

export function App() {
  const [language, setLanguage] = useState<Language | null>(null)

  useEffect(() => {
    void window.api.settings.getLanguage().then(setLanguage)
  }, [])

  useEffect(() => {
    if (language) document.documentElement.lang = language
  }, [language])

  if (!language) return null
  return (
    <I18nProvider language={language}>
      <Shell onLanguage={(l) => void window.api.settings.setLanguage(l).then(setLanguage)} />
    </I18nProvider>
  )
}

function Shell(props: { onLanguage(language: Language): void }) {
  const { t } = useI18n()
  const [section, setSection] = useState<SectionId>('search')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [demoMode, setDemoMode] = useState(false)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [loginUrl, setLoginUrl] = useState<string | null>(null)
  const [models, setModels] = useState<ModelInfo[]>([])
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [settings, setSettings] = useState<ChatSettings>({ model: null, reasoningEffort: null })
  const [chatNote, setChatNote] = useState<string | null>(null)
  const [jobsVersion, setJobsVersion] = useState(0)
  const signedIn = auth?.state === 'signed_in'

  const refreshAuth = useCallback(async () => setAuth(await window.api.auth.status()), [])
  const onJobsChanged = useCallback(() => setJobsVersion((v) => v + 1), [])

  useEffect(() => {
    void refreshAuth()
    void window.api.app.info().then((i) => setDemoMode(i.demoMode))
    void window.api.settings.get().then(setSettings)
    const id = window.api.onEvent((event) => {
      if (event.type === 'login_url') setLoginUrl(event.url)
    })
    return () => window.api.offEvent(id)
  }, [refreshAuth])

  // The model catalog is requested only after an explicit sign-in.
  useEffect(() => {
    if (!signedIn) {
      setModels([])
      return
    }
    setModelsError(null)
    window.api.models.list().then(setModels, (e: unknown) => setModelsError(translateError(t, e)))
  }, [signedIn, t])

  async function login() {
    setLoginUrl(null)
    setAuth({ state: 'logging_in' })
    setAuth(await window.api.auth.login())
    setLoginUrl(null)
  }

  async function changeSettings(next: ChatSettings) {
    const saved = await window.api.settings.set(next)
    setSettings(saved)
    const name = models.find((m) => m.slug === saved.model)?.displayName ?? t('models.default')
    setChatNote(t('models.changed', { name, effort: saved.reasoningEffort ?? t('models.effortDefault') }))
  }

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
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                fill="currentColor"
                d="M19.14 12.94a7.07 7.07 0 0 0 .05-.94 7.07 7.07 0 0 0-.05-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2.4h-3.84a.5.5 0 0 0-.49.42l-.36 2.54c-.59.24-1.13.56-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.67 8.88a.5.5 0 0 0 .12.64l2.03 1.58a7.4 7.4 0 0 0 0 1.88L2.79 14.56a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.39.31.6.22l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.54c.04.24.25.42.49.42h3.84c.24 0 .45-.18.49-.42l.36-2.54c.59-.24 1.13-.56 1.63-.94l2.39.96c.22.09.47 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.62ZM11.98 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"
              />
            </svg>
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
          <SidebarAccount
            auth={auth}
            loginUrl={loginUrl}
            onLogin={() => void login()}
            onCancel={() => void window.api.auth.cancelLogin()}
            onLogout={() => void window.api.auth.logout().then(setAuth)}
            signedIn={signedIn}
            demoMode={demoMode}
            models={models}
            modelsError={modelsError}
            settings={settings}
            onSettings={(s) => void changeSettings(s)}
          />
        </div>
      </nav>

      <main className="content">
        {/* Sections stay mounted so a running search or chat keeps its state when you switch. */}
        <div hidden={section !== 'search'}>
          <SearchSection canSearch={signedIn || demoMode} demoMode={demoMode} onJobsChanged={onJobsChanged} />
        </div>
        <div hidden={section !== 'jobs'}>
          <JobsSection version={jobsVersion} />
        </div>
        <div hidden={section !== 'dropped'}>
          <DroppedSection onJobsChanged={onJobsChanged} />
        </div>
        <div hidden={section !== 'schedule'}>
          <ScheduleSection />
        </div>
        <div hidden={section !== 'profile'}>
          <ProfileSection />
        </div>
        <div hidden={section !== 'chat'} className="fill">
          <ChatSection signedIn={signedIn} note={chatNote} />
        </div>
      </main>

      <RunningBadge onOpen={() => setSection('search')} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onLanguage={props.onLanguage} />
    </div>
  )
}
