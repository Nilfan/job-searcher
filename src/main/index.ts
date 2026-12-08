import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Codex, type ModelReasoningEffort, type ThreadOptions } from '@openai/codex-sdk'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, type WebContents } from 'electron'
import { appError, errorMessage, type ProgressKey } from '../shared/errors'
import type { CompanyListStatus, Preferences } from '../shared/search/request'
import type { JobValidity } from '../shared/search/records'
import type { InterestAreaInput } from '../shared/search/interest-areas'
import { BASIC_FIELDS, type BasicField } from '../shared/search/company-info-constants'
import {
  AI_PROVIDERS,
  LANGUAGES,
  THEMES,
  type AiProvider,
  type AppEvent,
  type ChatSettings,
  type JobDateField,
  type JobStatus,
  type LimitsState,
  type Language,
  type ProfileChanges,
  type ScheduleInput,
  type ModelInfo
} from '../shared/types'
import { CodexAuth } from './auth'
import { AiGate } from './ai-gate'
import { CodexChat } from './codex-chat'
import { ClaudeResearchAdapter, ProviderRouter } from './claude-code/adapter'
import { ClaudeChat } from './claude-code/chat'
import { ClaudeLimitsStore } from './claude-code/limits'
import { CLAUDE_MODELS, ClaudeAccount } from './claude-code/status'
import { codexEnv } from './codex-cli'
import { AppDb } from './db'
import { listModels } from './models'
import { demoLimits, readRateLimits } from './rate-limits'
import { DEMO_SOURCE, ExchangeRatesService, demoRatesFetch } from './exchange-rates'
import { readResume, RESUME_EXTENSIONS } from './resume'
import { CodexResearchAdapter, FakeResearchAdapter } from './search/adapters'
import { liftCompanyExclusion, restoreDropped } from './search/dropped'
import { CompanyInfoService } from './company-info/service'
import { demoJobVerifyAnswer } from './job-verify/demo'
import { JobVerifyService } from './job-verify/service'
import { demoAshbyFetch, demoJobImportResponder } from './job-import/demo'
import { JobImportService } from './job-import/service'
import { NotificationCenter, reported } from './notifications'
import { demoCompanyInfoAnswer } from './company-info/demo'
import { SalaryService } from './salary/service'
import { demoSalaryAnswer } from './salary/demo'
import { demoPreferenceAnswer } from './preferences/demo'
import { PreferenceService } from './preferences/service'
import { DirectionService, demoDirectionAnswer } from './search/directions'
import { normalizeLaunchParams, saveLaunchBlock } from './search/launch'
import { SAVABLE_BLOCKS, type SavableBlock } from '../shared/search/launch'
import { demoAreaSuggestAnswer } from './interest-areas/demo'
import { InterestAreaService } from './interest-areas/service'
import { demoResumeSummaryAnswer } from './resume-summary/demo'
import { ResumeSummaryService } from './resume-summary/service'
import { demoRoleImportAnswer } from './resume-roles/demo'
import { RoleImportService } from './resume-roles/service'
import { DataService } from './data/service'
import { DATA_PARTS, type DataPart } from '../shared/data'
import { SearchService } from './search/service'
import { Scheduler } from './scheduler'
import { AppTray } from './tray'
import { SettingsStore } from './settings'

const here = fileURLToPath(new URL('.', import.meta.url))

let mainWindow: BrowserWindow | null = null
let tray: AppTray | null = null
/** True once the user really quits (menu bar "Quit" or Cmd+Q); until then closing the window only hides it. */
let quitting = false
/** A page of the window holds unsaved changes (plan 7.6): a real quit asks first; hiding to the tray does not. */
let unsavedChanges = false
/** The user chose to quit without saving; the next before-quit goes through. */
let quitConfirmed = false

/**
 * Asks whether to quit with unsaved changes. The window is shown first so the question has a parent and the user
 * sees what would be lost. Returns true to quit.
 */
function confirmQuitWithUnsaved(language: Language): boolean {
  const ru = language === 'ru'
  if (mainWindow && !mainWindow.isDestroyed()) showWindow()
  const options = {
    type: 'warning' as const,
    message: ru
      ? 'Есть несохранённые изменения. Выйти без сохранения?'
      : 'You have unsaved changes. Quit without saving?',
    detail: ru
      ? 'Изменения на странице «Обо мне и резюме» будут потеряны.'
      : 'The changes on the About me page will be lost.',
    buttons: ru ? ['Остаться', 'Выйти без сохранения'] : ['Stay', 'Quit without saving'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  const answer = win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
  return answer === 1
}

/** Search and schedule events go to every window: a scheduled run has no "sender". */
function broadcast(event: AppEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send('app:event', event)
  }
  if (event.type === 'search_started' || event.type === 'search_finished' || event.type === 'schedules_changed')
    tray?.refresh()
}

/** Shows the window, creating it if needed, and brings the Dock icon back. */
function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow()
  if (mainWindow.isMinimized()) mainWindow.restore()
  void app.dock?.show()
  mainWindow.show()
  // The user asked for the window (menu bar, Dock, second launch): bring the app to the front.
  app.focus({ steal: true })
  mainWindow.focus()
}

/** Test adapter instead of Codex: no plan usage, demo data in a separate data folder. */
const DEMO_MODE = process.env.JOB_SEARCHER_FAKE_CODEX === '1'
// Demo mode gets its own data folder (database, settings, sign-in) and its own single-instance lock,
// so it can run next to the real app without touching it.
// JOB_SEARCHER_DATA_DIR (demo mode only) points at a throwaway folder, e.g. for UI checks that click around.
if (DEMO_MODE)
  app.setPath('userData', process.env.JOB_SEARCHER_DATA_DIR || join(app.getPath('appData'), 'job-searcher-demo'))

// One copy only: a second launch just shows the running one (two schedulers would search twice).
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()
else app.on('second-instance', () => showWindow())

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    // Smallest window the layout is checked at (plan 7.2): compact sidebar, stacked companies page.
    minWidth: 880,
    minHeight: 600,
    title: DEMO_MODE ? 'Job Searcher — DEMO' : 'Job Searcher',
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  // Links (job posts, answers, sign-in page) open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // The window never navigates away; reloading the same page is allowed (Vite reloads it in `npm run dev` after a
  // preload change, and a reload is not a way out of the app).
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })
  // A reloaded or crashed page has lost its draft: nothing left to warn about.
  win.webContents.on('did-start-loading', () => (unsavedChanges = false))
  win.webContents.on('render-process-gone', () => (unsavedChanges = false))
  win.webContents.on('destroyed', () => (unsavedChanges = false))
  // Closing the window keeps the app (and scheduled searches) running in the menu bar.
  win.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    win.hide()
    app.dock?.hide()
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(here, '../renderer/index.html'))
  return win
}

function threadOptionsFrom(settings: ChatSettings): Partial<ThreadOptions> {
  return {
    model: settings.model ?? undefined,
    modelReasoningEffort: (settings.reasoningEffort ?? undefined) as ModelReasoningEffort | undefined
  }
}

app.whenReady().then(() => {
  if (!isFirstInstance) return
  const userData = app.getPath('userData')
  // The app's own Codex home: a login in ~/.codex is NOT reused; the user signs in here explicitly.
  const codexHome = join(userData, 'codex-home')
  const workDir = join(userData, 'codex-work')
  const dataDir = userData
  const resumeDir = join(dataDir, 'resume')
  for (const dir of [codexHome, workDir, dataDir, resumeDir]) mkdirSync(dir, { recursive: true, mode: 0o700 })

  const db = new AppDb(join(dataDir, 'app.db'))
  db.markInterruptedRuns()
  const auth = new CodexAuth(codexHome)
  const settings = new SettingsStore(join(userData, 'settings.json'))
  // Plan 7.16: exchange rates for the salary hint; no network in demo mode.
  const exchangeRates = new ExchangeRatesService(
    join(userData, 'exchange-rates.json'),
    DEMO_MODE ? { fetch: demoRatesFetch(process.env.JOB_SEARCHER_DEMO_RATES), source: DEMO_SOURCE } : {}
  )
  // Before the window exists, so a saved theme shows from the first frame.
  nativeTheme.themeSource = settings.getTheme()
  const codex = new Codex({ env: codexEnv(codexHome) })
  const baseThread: ThreadOptions = {
    workingDirectory: workDir, // empty folder: Codex has no access to project files
    skipGitRepoCheck: true,
    sandboxMode: 'read-only',
    approvalPolicy: 'never',
    webSearchMode: 'live'
  }
  // One ChatGPT request at a time across the app; every window shows what is running.
  const gate = new AiGate((activity) => broadcast({ type: 'ai_activity', activity }))
  // Plan 4.8: warnings and errors of finished AI tasks, for the current run of the app.
  const notifications = new NotificationCenter((list) => broadcast({ type: 'notifications_changed', list }))
  /** Runs a user-started AI task; its failure (not a refusal before it started, not a Stop) is a notification. */
  const report = <T>(kind: Parameters<typeof reported>[2], run: () => Promise<T>, url: string | null = null) =>
    reported(notifications, gate, kind, run, url)
  const chat = new CodexChat({ ...baseThread, ...threadOptionsFrom(settings.get()) }, codex, gate)
  // Plan 8.2 (technical part): the test chat through the user's own Claude Code and claude.ai subscription.
  const claude = new ClaudeAccount({
    connected: () => settings.getClaudeConnected(),
    setConnected: (connected) => settings.setClaudeConnected(connected)
  })
  const claudeLimits = new ClaudeLimitsStore(join(userData, 'claude-limits.json'))
  /** Claude's limits arrive with its answers (chat and every other task). */
  const onClaudeRateLimit = (info: unknown) => {
    void claude.status().then((s) => {
      const limits = claudeLimits.update(info, s.state === 'signed_in' ? s.subscription : null)
      if (limits) broadcast({ type: 'claude_limits_changed', limits })
    })
  }
  const claudeChat = new ClaudeChat({
    onRateLimit: onClaudeRateLimit,
    binary: () => claude.usablePath(),
    settings: () => settings.getClaude(),
    workDir: join(userData, 'claude-work'),
    gate
  })
  // Plan 8.2: every AI task runs on the account selected in the menu, or on the one its own dialog chose.
  const research = new ProviderRouter(
    {
      openai: new CodexResearchAdapter(codex, () => ({ ...baseThread, ...threadOptionsFrom(settings.get()) })),
      claude: new ClaudeResearchAdapter({
        binary: () => claude.usablePath(),
        settings: () => settings.getClaude(),
        workDir: join(userData, 'claude-work'),
        onRateLimit: onClaudeRateLimit
      })
    },
    () => settings.getProvider()
  )
  /** The model settings of the account selected in the menu. */
  const accountSettings = () => (settings.getProvider() === 'claude' ? settings.getClaude() : settings.get())
  /**
   * Is the account ready (default: the one selected in the menu)? Claude reports its own reason (not found, signed
   * out, not a subscription, disconnected) instead of "sign in with ChatGPT".
   */
  const canUseAccount = async (provider?: AiProvider): Promise<boolean> => {
    if ((provider ?? settings.getProvider()) === 'claude') {
      if (!(await claude.usablePath())) throw appError('claudeUnavailable')
      return true
    }
    return auth.canUse()
  }
  const search = new SearchService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter(undefined, 1500) : research,
    model: () => (DEMO_MODE ? null : accountSettings().model),
    effort: () => (DEMO_MODE ? null : accountSettings().reasoningEffort),
    provider: () => settings.getProvider(),
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onStarted: (_runId, trigger) => broadcast({ type: 'search_started', trigger }),
    onFinished: (run) => {
      broadcast({ type: 'search_finished', run })
      // Plan 4.8: a failed run (manual or scheduled) is an error of the notification center; a Stop is not.
      if (run.status === 'failed') notifications.error('search', run.error ?? '')
      if (!DEMO_MODE) void refreshLimits() // a search spends plan usage
    }
  })
  // Stage 5: "Choose directions" in the search dialog, offline.
  const directions = new DirectionService({
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter(() => demoDirectionAnswer(), 1000) : research,
    canUse: (provider?: AiProvider) => canUseAccount(provider)
  })
  // Clearing data on request (Stage 3.9): refused while a ChatGPT task that touches the part is running.
  const data = new DataService({ db, gate, resumeDir, broadcast: (type) => broadcast({ type }) })
  // Preference profiles: offline sessions only (the adapter switches web, network and tools off per session).
  const preferences = new PreferenceService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoPreferenceAnswer(prompt), 1200) : research,
    model: () => (DEMO_MODE ? null : accountSettings().model),
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onChanged: () => broadcast({ type: 'preferences_changed' })
  })
  // Interest-area suggestions (plan 4.2): offline sessions only, like preference profiles.
  const areaSuggest = new InterestAreaService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoAreaSuggestAnswer(prompt), 1200) : research,
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onChanged: () => broadcast({ type: 'interest_areas_changed' })
  })
  // Plan 9.1: the resume summary for the search, offline, with the model chosen in its dialog.
  const resumeSummary = new ResumeSummaryService({
    db,
    gate,
    adapter: DEMO_MODE
      ? new FakeResearchAdapter((_attempt, prompt) => demoResumeSummaryAnswer(prompt), 1500)
      : research,
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onChanged: () => broadcast({ type: 'profile_changed' })
  })
  // Plan 9.3: roles and stack from the original resume, offline, with the app's model; nothing is saved by it.
  const roleImport = new RoleImportService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoRoleImportAnswer(prompt), 1200) : research,
    canUse: (provider?: AiProvider) => canUseAccount(provider)
  })
  // Verifying one job the user added by hand: a web check of its own link, with the app's model.
  const jobVerify = new JobVerifyService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoJobVerifyAnswer(prompt), 1500) : research,
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onState: (jobId) => broadcast({ type: 'job_verify_state', jobId })
  })
  // Plan 4.8: adding one job by its URL, a web check of that link with the account and model of its dialog.
  const jobImport = new JobImportService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter(demoJobImportResponder(), 1500) : research,
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    isDemo: DEMO_MODE,
    // Demo mode never calls Ashby's real API: a local stand-in serves a demo board.
    fetch: DEMO_MODE ? demoAshbyFetch : undefined,
    onChanged: () => {
      broadcast({ type: 'jobs_changed' })
      broadcast({ type: 'companies_changed' }) // the job's company may be new
    },
    onState: (running) => broadcast({ type: 'job_import_state', running }),
    onFinished: (url, outcome) => {
      const saved = 'result' in outcome && (outcome.result.status === 'added' || outcome.result.status === 'updated')
      broadcast({ type: 'job_import_finished', url, saved })
      if ('result' in outcome) notifications.jobImport(url, outcome.result)
      else notifications.error('job_import', outcome.error, url)
      if (!DEMO_MODE) void refreshLimits() // a model call spends plan usage
    }
  })
  // Basic company information: a short web lookup per company, with a model the user picks for it.
  const companyInfo = new CompanyInfoService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoCompanyInfoAnswer(prompt), 1500) : research,
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onState: (state) => broadcast({ type: 'company_info_state', state }),
    onCompanyChanged: () => broadcast({ type: 'companies_changed' })
  })
  // Stage 7: expected salary of selected jobs, a short web lookup per job with a model the user picks for it.
  const salary = new SalaryService({
    db,
    gate,
    adapter: DEMO_MODE ? new FakeResearchAdapter((_attempt, prompt) => demoSalaryAnswer(prompt), 1500) : research,
    language: () => settings.getLanguage(),
    canUse: (provider?: AiProvider) => canUseAccount(provider),
    onState: (state) => broadcast({ type: 'salary_state', state }),
    onJobChanged: () => broadcast({ type: 'jobs_changed' })
  })
  const onProgress = (key: ProgressKey, detail?: string) =>
    broadcast({ type: 'search_progress', key, detail: detail ?? null })
  const scheduler = new Scheduler({
    db,
    aiBusy: () => gate.busy,
    search,
    onProgress,
    onChanged: () => broadcast({ type: 'schedules_changed' })
  })
  let models: ModelInfo[] = []

  const emitTo = (sender: WebContents) => (event: AppEvent) => {
    if (!sender.isDestroyed()) sender.send('app:event', event)
  }

  ipcMain.handle('app:info', () => ({ demoMode: DEMO_MODE }))

  ipcMain.handle('auth:status', () => auth.status())
  ipcMain.handle('rates:get', (_event, force: unknown) => exchangeRates.get(force === true))
  // Plan usage limits, read from Codex only when signed in; one request at a time.
  let limits: LimitsState = { state: 'none' }
  let limitsInFlight: Promise<LimitsState> | null = null
  const refreshLimits = (): Promise<LimitsState> => {
    limitsInFlight ??= (async () => {
      if (DEMO_MODE) limits = { state: 'ok', limits: demoLimits() }
      else if (!(await auth.canUse())) limits = { state: 'none' }
      else {
        try {
          limits = { state: 'ok', limits: await readRateLimits(codexHome) }
        } catch (e) {
          limits = { state: 'error', message: e instanceof Error ? e.message : String(e) }
        }
      }
      broadcast({ type: 'limits_changed', limits })
      return limits
    })().finally(() => {
      limitsInFlight = null
    })
    return limitsInFlight
  }
  ipcMain.handle('limits:get', (_event, refresh: unknown) =>
    refresh === true || limits.state === 'none' ? refreshLimits() : limits
  )
  const limitsTimer = setInterval(() => void refreshLimits(), 5 * 60_000)

  ipcMain.handle('auth:login', async (event) => {
    const status = await auth.login((url) => emitTo(event.sender)({ type: 'login_url', url }))
    void refreshLimits()
    return status
  })
  ipcMain.handle('auth:cancel', () => auth.cancelLogin())
  ipcMain.handle('auth:logout', async () => {
    chat.reset()
    search.cancel()
    preferences.cancel()
    const status = await auth.logout()
    limits = { state: 'none' }
    broadcast({ type: 'limits_changed', limits })
    return status
  })

  ipcMain.handle('models:list', async () => {
    if (!(await auth.canUse())) return []
    models = await listModels(codexHome)
    return models
  })

  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:set', (_event, next: ChatSettings) => {
    const model = models.find((m) => m.slug === next?.model)
    const effortOk = model?.efforts.some((e) => e.effort === next?.reasoningEffort) ?? false
    const saved = settings.set({
      model: model ? model.slug : null,
      reasoningEffort: model && effortOk ? next.reasoningEffort : null
    })
    chat.configure(threadOptionsFrom(saved))
    return saved
  })

  ipcMain.handle('settings:getProvider', () => settings.getProvider())
  ipcMain.handle('settings:setProvider', (_event, provider: unknown) => {
    const valid = AI_PROVIDERS.find((p) => p === provider)
    if (!valid) throw new Error('Unknown provider')
    // Switching sends nothing; each chat starts afresh with the chosen account.
    chat.reset()
    claudeChat.reset()
    return settings.setProvider(valid)
  })
  ipcMain.handle('settings:getClaudeChat', () => settings.getClaude())
  ipcMain.handle('settings:setClaudeChat', (_event, next: ChatSettings) => {
    const model = CLAUDE_MODELS.find((m) => m.slug === next?.model)
    const effortOk = model?.efforts.some((e) => e.effort === next?.reasoningEffort) ?? false
    const saved = settings.setClaude({
      model: model ? model.slug : null,
      reasoningEffort: model && effortOk ? next.reasoningEffort : null
    })
    claudeChat.reset()
    return saved
  })
  ipcMain.handle('claude:status', (_event, refresh: unknown) => claude.status(refresh === true))
  ipcMain.handle('claude:login', (event) =>
    claude.login((url) => emitTo(event.sender)({ type: 'claude_login_url', url }))
  )
  ipcMain.handle('claude:cancelLogin', () => claude.cancelLogin())
  ipcMain.handle('claude:setConnected', (_event, connected: unknown) => {
    // Disconnecting stops what Claude is doing for this app; nothing else is touched.
    if (connected !== true) claudeChat.reset()
    return claude.setConnected(connected === true)
  })
  ipcMain.handle('claude:models', () => CLAUDE_MODELS)
  ipcMain.handle('claude:limits', () => claudeLimits.get())

  ipcMain.handle('settings:getLanguage', () => settings.getLanguage())
  ipcMain.handle('settings:setLanguage', (_event, language: unknown) => {
    const lang = LANGUAGES.find((l) => l === language)
    if (!lang) throw new Error('Unknown language')
    const saved = settings.setLanguage(lang as Language)
    tray?.refresh()
    return saved
  })

  ipcMain.handle('settings:getTheme', () => settings.getTheme())
  ipcMain.handle('settings:setTheme', (_event, theme: unknown) => {
    const valid = THEMES.find((t) => t === theme)
    if (!valid) throw new Error('Unknown theme')
    // The renderer's colors are system colors and `color-scheme`, so the whole window follows this.
    nativeTheme.themeSource = valid
    return settings.setTheme(valid)
  })

  ipcMain.handle('profile:get', () => db.getProfile())
  ipcMain.handle('profile:pickResume', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const ru = settings.getLanguage() === 'ru'
    const options = {
      title: ru ? 'Выберите резюме' : 'Choose your resume',
      properties: ['openFile' as const],
      filters: [{ name: ru ? 'Резюме (PDF, TXT, MD)' : 'Resume (PDF, TXT, MD)', extensions: RESUME_EXTENSIONS }]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || !picked.filePaths[0]) return null
    const path = picked.filePaths[0]
    const resume = await readResume(path)
    copyFileSync(path, join(resumeDir, resume.fileName))
    db.setResume(resume.fileName, resume.text)
    return db.getProfile()
  })
  ipcMain.handle('profile:saveResumeText', (_event, text: unknown) => {
    db.saveResumeText(typeof text === 'string' ? text : '')
    return db.getProfile()
  })
  ipcMain.handle('profile:removeResume', () => {
    // Text and the stored copy of the file (Stage 3.9), refused while a search or a job check reads it.
    data.clear('resume')
    return db.getProfile()
  })
  ipcMain.handle('profile:savePreferences', (_event, preferences: Preferences) => {
    db.savePreferences(preferences)
    return db.getProfile()
  })

  ipcMain.handle('profile:saveCriteria', (_event, criteria: unknown) => {
    db.saveCriteria(criteria)
    return db.getProfile()
  })
  // Plan 7.6: About me has one Save; the changed parts are written together or not at all.
  ipcMain.handle('profile:save', (_event, changes: unknown) => {
    const c = (changes && typeof changes === 'object' ? changes : {}) as ProfileChanges
    db.saveProfile({
      resumeText: typeof c.resumeText === 'string' ? c.resumeText : undefined,
      resumeSummary: typeof c.resumeSummary === 'string' ? c.resumeSummary : undefined,
      preferences: c.preferences && typeof c.preferences === 'object' ? c.preferences : undefined,
      criteria: c.criteria && typeof c.criteria === 'object' ? c.criteria : undefined
    })
    return db.getProfile()
  })

  // Plan 9.1: the resume summary. The result is saved by the service; a failure keeps the earlier summary.
  ipcMain.handle('profile:summarizeResume', async (_event, choice: unknown) => {
    const c = (choice && typeof choice === 'object' ? choice : {}) as {
      model?: unknown
      effort?: unknown
      provider?: unknown
    }
    try {
      return await report('resume_summary', () => resumeSummary.summarize(modelChoice(c.model, c.effort, c.provider)))
    } finally {
      if (!DEMO_MODE) void refreshLimits() // a model call spends plan usage
    }
  })
  ipcMain.handle('profile:cancelSummary', () => resumeSummary.cancel())
  ipcMain.handle('profile:importRoles', async () => {
    try {
      return await report('resume_roles', () => roleImport.extract())
    } finally {
      if (!DEMO_MODE) void refreshLimits() // a model call spends plan usage
    }
  })
  ipcMain.handle('profile:cancelImportRoles', () => roleImport.cancel())
  ipcMain.handle('profile:markSummaryCurrent', () => {
    db.markSummaryCurrent()
    broadcast({ type: 'profile_changed' })
    return db.getProfile()
  })

  ipcMain.handle('search:launchState', () => search.launchState())
  ipcMain.handle('search:preview', (_event, draft: unknown, fingerprint: unknown) =>
    search.preview(draft, typeof fingerprint === 'string' ? fingerprint : undefined)
  )
  ipcMain.handle('search:suggestDirections', async (_event, draft: unknown) => {
    const params = normalizeLaunchParams(draft, search.savedParams(), false)
    const result = await report('directions', () => directions.suggest(params))
    if (!DEMO_MODE) void refreshLimits() // a model call spends plan usage
    return result
  })
  ipcMain.handle('search:cancelDirections', () => directions.cancel())
  ipcMain.handle('search:saveBlock', (_event, block: unknown, draft: unknown) => {
    if (!SAVABLE_BLOCKS.includes(block as SavableBlock)) throw appError('badId')
    const params = normalizeLaunchParams(draft, search.savedParams(), false)
    const { notSaved } = saveLaunchBlock(db, block as SavableBlock, params)
    for (const type of ['profile_changed', 'preferences_changed', 'interest_areas_changed'] as const)
      broadcast({ type })
    return { state: search.launchState(), notSaved }
  })
  // A manual search always sends a prompt the user has seen and confirmed.
  ipcMain.handle('search:start', (_event, previewId: unknown) => {
    if (typeof previewId !== 'string') throw appError('promptExpired')
    return search.run(onProgress, 'manual', previewId)
  })
  ipcMain.handle('search:cancel', () => search.cancel())
  ipcMain.handle('search:isRunning', () => search.running)
  ipcMain.handle('search:lastRun', () => db.lastRun())
  ipcMain.handle('dropped:list', () => db.listDropped())
  ipcMain.handle('dropped:restore', (_event, id: unknown) => {
    if (typeof id !== 'number') throw appError('badId')
    restoreDropped(db, id, DEMO_MODE)
    broadcast({ type: 'jobs_changed' })
    broadcast({ type: 'dropped_changed' })
    return db.listDropped()
  })
  ipcMain.handle('dropped:liftCompanyExclusion', (_event, companyId: unknown, droppedIds: unknown) => {
    const ids = Array.isArray(droppedIds) ? droppedIds.map(id) : []
    liftCompanyExclusion(db, id(companyId), ids, DEMO_MODE)
    broadcast({ type: 'jobs_changed' })
    broadcast({ type: 'companies_changed' })
    broadcast({ type: 'dropped_changed' })
    return db.listDropped()
  })

  ipcMain.handle('schedules:list', () => scheduler.list())
  const changedSchedules = <T>(result: T): T => {
    broadcast({ type: 'schedules_changed' })
    return result
  }
  ipcMain.handle('schedules:create', (_event, input: ScheduleInput) => changedSchedules(scheduler.create(input)))
  ipcMain.handle('schedules:update', (_event, id: unknown, input: ScheduleInput) => {
    if (typeof id !== 'number') throw appError('badId')
    return changedSchedules(scheduler.update(id, input))
  })
  ipcMain.handle('schedules:remove', (_event, id: unknown) => {
    if (typeof id !== 'number') throw appError('badId')
    return changedSchedules(scheduler.remove(id))
  })

  ipcMain.handle('jobs:list', () => db.listJobs())
  ipcMain.handle('jobs:setStatus', (_event, id: unknown, status: unknown) => {
    if (typeof id !== 'number') throw appError('badId')
    const { companyChanged } = db.setJobStatus(id, (status ?? null) as JobStatus | null)
    // The company's status follows its jobs' statuses; other windows and the Companies page refresh.
    if (companyChanged) broadcast({ type: 'companies_changed' })
    return db.listJobs()
  })
  ipcMain.handle('jobs:setDate', (_event, id: unknown, field: unknown, date: unknown) => {
    if (typeof id !== 'number') throw appError('badId')
    if (field !== 'appliedAt' && field !== 'rejectedAt') throw appError('badDate')
    if (date !== null && typeof date !== 'string') throw appError('badDate')
    db.setJobDate(id, field as JobDateField, date === '' ? null : (date as string | null))
    return db.listJobs()
  })

  // User feedback. Inputs are checked here for type and again in AppDb for range.
  const rating = (x: unknown) => (x === null || typeof x === 'number' ? x : NaN)
  const note = (x: unknown) => (typeof x === 'string' ? x : null)
  const id = (x: unknown) => {
    if (typeof x !== 'number') throw appError('badId')
    return x
  }
  // The user's own preference: text and direction are checked again (trimmed, length, enum) in AppDb.
  const customText = (x: unknown) => (typeof x === 'string' ? x : '')
  const preferenceDirection = (x: unknown) => {
    if (x !== 'more' && x !== 'less') throw appError('badId')
    return x
  }
  const jobsChanged = () => {
    broadcast({ type: 'jobs_changed' })
    return db.listJobs()
  }
  const companiesChanged = () => {
    broadcast({ type: 'companies_changed' })
    return db.listCompanyRecords()
  }
  ipcMain.handle('jobs:setRating', (_event, jobId: unknown, value: unknown) => {
    db.setJobRating(id(jobId), rating(value))
    return jobsChanged()
  })
  ipcMain.handle('jobs:setNote', (_event, jobId: unknown, value: unknown) => {
    db.setJobNote(id(jobId), note(value))
    return jobsChanged()
  })
  ipcMain.handle('jobs:verifyState', () => jobVerify.verifying)
  ipcMain.handle('jobs:cancelVerify', () => jobVerify.cancel())
  ipcMain.handle('jobs:verify', async (_event, jobId: unknown) => {
    const { notes } = await report('job_verify', () => jobVerify.verify(id(jobId)))
    broadcast({ type: 'companies_changed' }) // the company website may have been filled
    if (!DEMO_MODE) void refreshLimits() // a check spends plan usage
    return { jobs: jobsChanged(), notes }
  })
  // Plan 4.8: the link is checked here again (never only in the page); nothing is sent before jobs:import.
  ipcMain.handle('jobs:checkImport', (_event, url: unknown) => jobImport.check(url))
  // Plan 4.8: resolves once the task is accepted (the dialog closes); the result arrives as a notification.
  ipcMain.handle('jobs:import', (_event, url: unknown, choice: unknown) => {
    const c = (choice && typeof choice === 'object' ? choice : {}) as {
      model?: unknown
      effort?: unknown
      provider?: unknown
    }
    return jobImport.start(url, modelChoice(c.model, c.effort, c.provider))
  })
  ipcMain.handle('jobs:importState', () => jobImport.current)
  ipcMain.handle('notifications:list', () => notifications.all())
  ipcMain.handle('notifications:dismiss', (_event, noticeId: unknown) => notifications.dismiss(id(noticeId)))
  ipcMain.handle('jobs:cancelImport', () => jobImport.cancel())
  ipcMain.handle('jobs:setValidity', (_event, jobId: unknown, validity: unknown, reason: unknown) => {
    db.setJobValidity(id(jobId), validity as JobValidity, note(reason))
    return jobsChanged()
  })

  ipcMain.handle('ai:current', () => gate.current)
  ipcMain.handle('data:summary', () => data.summary())
  ipcMain.handle('data:clear', (_event, part: unknown) => {
    if (!DATA_PARTS.includes(part as DataPart)) throw appError('badId')
    data.clear(part as DataPart)
    // Waiting area suggestions were made from the cleared data: they go too.
    if (part === 'preferences' || part === 'all') areaSuggest.dismiss()
    return data.summary()
  })
  ipcMain.handle('companies:delete', (_event, companyId: unknown) => data.deleteCompany(id(companyId)))
  ipcMain.handle('jobs:delete', (_event, jobId: unknown) => data.deleteJob(id(jobId)))
  ipcMain.handle('preferences:state', () => preferences.state())
  ipcMain.handle('preferences:build', async (_event, kind: unknown) => {
    if (kind !== 'company' && kind !== 'job') throw appError('badId')
    const result = await report('preferences', () => preferences.build(kind))
    if (!DEMO_MODE && result.status === 'built') void refreshLimits() // a build spends plan usage
    return result
  })
  ipcMain.handle('preferences:cancel', () => preferences.cancel())
  ipcMain.handle('preferences:setEnabled', (_event, profileId: unknown, index: unknown, enabled: unknown) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw appError('badId')
    preferences.setEnabled(id(profileId), index, enabled === true)
  })
  ipcMain.handle('preferences:dismiss', (_event, profileId: unknown, index: unknown) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw appError('badId')
    preferences.dismiss(id(profileId), index)
  })
  ipcMain.handle('preferences:addCustom', (_event, kind: unknown, text: unknown, direction: unknown) => {
    if (kind !== 'company' && kind !== 'job') throw appError('badId')
    preferences.addCustom(kind, customText(text), preferenceDirection(direction))
  })
  ipcMain.handle('preferences:updateCustom', (_event, customId: unknown, text: unknown, direction: unknown) => {
    preferences.updateCustom(id(customId), customText(text), preferenceDirection(direction))
  })
  ipcMain.handle('preferences:setCustomEnabled', (_event, customId: unknown, enabled: unknown) => {
    preferences.setCustomEnabled(id(customId), enabled === true)
  })
  ipcMain.handle('preferences:deleteCustom', (_event, customId: unknown) => {
    preferences.deleteCustom(id(customId))
  })
  ipcMain.handle('preferences:clear', (_event, kind: unknown) => {
    if (kind !== 'company' && kind !== 'job') throw appError('badId')
    return preferences.clear(kind)
  })

  // Stage 4: interest areas. No model call; the input is cleaned and checked again in AppDb.
  const interestAreasChanged = () => {
    broadcast({ type: 'interest_areas_changed' })
    return db.listInterestAreas()
  }
  const areaInput = (x: unknown): InterestAreaInput => {
    const v = (x ?? {}) as Record<string, unknown>
    return {
      name: typeof v.name === 'string' ? v.name : '',
      description: typeof v.description === 'string' ? v.description : '',
      examples: Array.isArray(v.examples) ? v.examples.filter((e): e is string => typeof e === 'string') : []
    }
  }
  ipcMain.handle('interestAreas:list', () => db.listInterestAreas())
  // Plan 7.10: retired "interesting product domains", offered one by one as interest areas.
  ipcMain.handle('profile:adoptRetiredDomain', (_event, domain: unknown) => {
    db.adoptRetiredDomain(String(domain ?? ''))
    interestAreasChanged()
    return db.getProfile()
  })
  ipcMain.handle('profile:dismissRetiredDomains', () => {
    db.dismissRetiredDomains()
    return db.getProfile()
  })
  ipcMain.handle('interestAreas:add', (_event, input: unknown) => {
    db.addInterestArea(areaInput(input))
    return interestAreasChanged()
  })
  ipcMain.handle('interestAreas:update', (_event, areaId: unknown, input: unknown) => {
    db.updateInterestArea(id(areaId), areaInput(input))
    return interestAreasChanged()
  })
  ipcMain.handle('interestAreas:setActive', (_event, areaId: unknown, active: unknown) => {
    db.setInterestAreaActive(id(areaId), active === true)
    return interestAreasChanged()
  })
  ipcMain.handle('interestAreas:remove', (_event, areaId: unknown) => {
    db.deleteInterestArea(id(areaId))
    return interestAreasChanged()
  })
  ipcMain.handle('interestAreas:suggestState', () => areaSuggest.state())
  ipcMain.handle('interestAreas:suggest', async () => {
    const result = await report('interest_areas', () => areaSuggest.suggest())
    if (!DEMO_MODE && result.status !== 'no_input') void refreshLimits() // a request spends plan usage
    return result
  })
  ipcMain.handle('interestAreas:cancelSuggest', () => areaSuggest.cancel())
  ipcMain.handle('interestAreas:pickSuggestions', (_event, at: unknown, indexes: unknown) => {
    if (typeof at !== 'string' || !Array.isArray(indexes)) throw appError('badId')
    return areaSuggest.pick(
      at,
      indexes.filter((i): i is number => typeof i === 'number')
    )
  })
  ipcMain.handle('interestAreas:dismissSuggestions', () => areaSuggest.dismiss())

  ipcMain.handle('companies:setBasicInfo', (_event, companyId: unknown, values: unknown) => {
    const v = (values ?? {}) as Record<string, unknown>
    const clean: Partial<Record<BasicField, string | null>> = {}
    for (const f of BASIC_FIELDS) if (f in v) clean[f] = typeof v[f] === 'string' ? (v[f] as string) : null
    db.setCompanyBasicInfo(id(companyId), clean)
    return companiesChanged()
  })
  const companyIds = (x: unknown) => (Array.isArray(x) ? x.map(id) : [])
  ipcMain.handle('companyInfo:plan', (_event, ids: unknown, updateExisting: unknown) =>
    companyInfo.plan(companyIds(ids), updateExisting === true)
  )
  ipcMain.handle('companyInfo:state', () => companyInfo.current())
  ipcMain.handle('companyInfo:cancel', () => companyInfo.cancel())
  ipcMain.handle(
    'companyInfo:fill',
    async (_event, ids: unknown, model: unknown, effort: unknown, update: unknown, provider: unknown) => {
      const state = await report('company_info', () =>
        companyInfo.fill(companyIds(ids), modelChoice(model, effort, provider), update === true)
      )
      notifications.failedItems(
        'company_info',
        state.items.filter((i) => i.state === 'error').map((i) => ({ name: i.name, message: i.message ?? '' }))
      )
      if (!DEMO_MODE && state.items.some((i) => i.state !== 'skipped')) void refreshLimits() // a fill spends plan usage
      return state
    }
  )
  /**
   * Only a model from the chosen account's list, and only one of its efforts; anything else falls back to that
   * account's setting. Plan 8.2: the account is the one the dialog chose, else the one selected in the menu.
   */
  const modelChoice = (model: unknown, effort: unknown, provider?: unknown) => {
    const account: AiProvider = AI_PROVIDERS.find((p) => p === provider) ?? settings.getProvider()
    const catalog = account === 'claude' ? CLAUDE_MODELS : models
    const chosen = DEMO_MODE ? undefined : catalog.find((m) => m.slug === model)
    return {
      model: chosen?.slug ?? null,
      effort: chosen?.efforts.some((e) => e.effort === effort) ? (effort as string) : null,
      provider: account
    }
  }
  const jobIds = (x: unknown) => (Array.isArray(x) ? x.map(id) : [])
  ipcMain.handle('salary:plan', (_event, ids: unknown, refresh: unknown) => salary.plan(jobIds(ids), refresh === true))
  ipcMain.handle('salary:state', () => salary.current())
  ipcMain.handle('salary:cancel', () => salary.cancel())
  ipcMain.handle(
    'salary:fill',
    async (_event, ids: unknown, model: unknown, effort: unknown, refresh: unknown, provider: unknown) => {
      const state = await report('salary', () =>
        salary.fill(jobIds(ids), modelChoice(model, effort, provider), refresh === true)
      )
      notifications.failedItems(
        'salary',
        state.items
          .filter((i) => i.state === 'error')
          .map((i) => ({ name: `${i.title} — ${i.company}`, message: i.message ?? '' }))
      )
      if (!DEMO_MODE && state.items.some((i) => i.state !== 'skipped')) void refreshLimits() // spends plan usage
      return state
    }
  )
  ipcMain.handle('companies:list', () => db.listCompanyRecords())
  ipcMain.handle('companies:add', (_event, name: unknown) => {
    db.addCompany(typeof name === 'string' ? name : '')
    return companiesChanged()
  })
  ipcMain.handle('companies:setRating', (_event, companyId: unknown, value: unknown) => {
    db.setCompanyRating(id(companyId), rating(value))
    return companiesChanged()
  })
  ipcMain.handle('companies:setNote', (_event, companyId: unknown, value: unknown) => {
    db.setCompanyNote(id(companyId), note(value))
    return companiesChanged()
  })
  ipcMain.handle('companies:setListStatus', (_event, companyId: unknown, status: unknown) => {
    db.setCompanyListStatusById(id(companyId), status as CompanyListStatus)
    return companiesChanged()
  })
  ipcMain.handle('companies:setNameAmbiguous', (_event, companyId: unknown, ambiguous: unknown) => {
    db.setCompanyNameAmbiguous(id(companyId), ambiguous === true)
    return companiesChanged()
  })
  ipcMain.handle('companies:chooseCandidate', (_event, companyId: unknown, index: unknown) => {
    db.chooseCompanyCandidate(id(companyId), Number(index))
    return companiesChanged()
  })

  ipcMain.handle('chat:send', async (event, text: unknown) => {
    if (typeof text !== 'string' || !text.trim()) return
    const emit = emitTo(event.sender)
    // Plan 8.2: the account chosen in the menu; ClaudeChat checks its own sign-in before each turn.
    if (settings.getProvider() === 'claude') return claudeChat.send(text, emit)
    if (!(await auth.canUse())) {
      emit({ type: 'error', kind: 'not_logged_in', message: errorMessage('signInFirst') })
      return
    }
    return chat.send(text, emit)
  })
  ipcMain.handle('chat:abort', () => {
    chat.abort()
    claudeChat.abort()
  })
  ipcMain.handle('chat:reset', () => {
    chat.reset()
    claudeChat.reset()
  })

  mainWindow = createWindow()
  tray = new AppTray(join(app.getAppPath(), 'resources'), {
    state: () => ({
      running: search.running,
      nextRunAt:
        scheduler
          .list()
          .map((s) => s.nextRunAt)
          .filter((x): x is string => x !== null)
          .sort()[0] ?? null,
      language: settings.getLanguage()
    }),
    open: showWindow,
    quit: () => app.quit()
  })
  // Started after the window exists, so a catch-up run right after launch is visible.
  scheduler.start()
  app.on('activate', showWindow)
  ipcMain.on('app:unsavedChanges', (_event, unsaved: unknown) => {
    unsavedChanges = unsaved === true
  })
  app.on('before-quit', (event) => {
    // Plan 7.6: a real quit (menu bar, Cmd+Q, Dock) with unsaved changes asks first; "Stay" keeps the app as it was.
    if (unsavedChanges && !quitConfirmed) {
      if (!confirmQuitWithUnsaved(settings.getLanguage())) {
        event.preventDefault()
        return
      }
      quitConfirmed = true
    }
    quitting = true
    clearInterval(limitsTimer)
    tray?.destroy()
    scheduler.stop()
    chat.abort()
    claudeChat.abort()
    search.cancel()
    preferences.cancel()
    jobImport.cancel()
    auth.cancelLogin()
    db.close()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
