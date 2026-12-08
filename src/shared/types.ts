/** Contract between the Electron main process and the renderer. No secrets cross this boundary. */

import type { ErrorCode, ProgressKey } from './errors'
import type { CompanyListStatus, CompanyStatusSource, Preferences, SearchCriteria } from './search/request'
import type {
  CompanyFacts,
  CompanyOrigin,
  CONFIDENCE,
  JobBrief,
  JobValidity,
  ValiditySource,
  SALARY_COMPONENTS,
  SALARY_KINDS,
  SALARY_PERIODS,
  Source
} from './search/records'
import type { LastFill } from './search/records'
import type { JobAssessment } from './search/assessment'
import type { JobImportCheck, JobImportOrigin, JobImportResult, JobImportRunning } from './search/job-import-constants'
import type { AppNotification } from './notifications'
import type { RatesState } from './search/currencies'
import type { SalaryBasisNote, SalaryPlan, SalaryResearch, SalaryRunState } from './search/salary-constants'
import type {
  DirectionOption,
  LaunchChange,
  LaunchDirectionMode,
  LaunchParams,
  LaunchPreview,
  LaunchState,
  SavableBlock
} from './search/launch'
import type {
  InterestArea,
  InterestAreaInput,
  InterestAreaSuggestResult,
  InterestAreaSuggestState
} from './search/interest-areas'
import type { DataPart, DataSummary } from './data'
import type { AiActivity } from './ai-activity'
import type { RoleImport } from './search/resume-roles'
import type { BasicValues, FillPlan, FillRunState } from './search/company-info-constants'
import type {
  CompanyInput,
  JobInput,
  PreferenceDirection,
  PreferenceItem,
  StoredProfileContent
} from './search/preferences'
import type { ProfileKind } from './search/feedback'
import type { BatchDirection, JobFinding, RejectedCandidate } from './search/result'

export type AuthMode = 'chatgpt' | 'api_key' | 'unknown'

/** Sign-in state of the app's own Codex home (separate from ~/.codex). */
export type AuthStatus =
  | { state: 'signed_out'; version: string }
  | { state: 'logging_in' }
  | { state: 'signed_in'; version: string }
  /** Signed in, but not with ChatGPT (e.g. API key): the chat stays locked. */
  | { state: 'rejected'; version: string; mode: AuthMode; detail: string }
  | { state: 'error'; detail: string }

export interface ModelInfo {
  slug: string
  displayName: string
  description: string
  defaultEffort: string | null
  efforts: { effort: string; description: string }[]
}

/** null = let Codex use its default. */
export interface ChatSettings {
  model: string | null
  reasoningEffort: string | null
}

/**
 * Plan 8.2 (technical part): the AI accounts the app knows. "openai" = ChatGPT through the Codex SDK (every feature);
 * "claude" = the user's own Claude Code CLI with their claude.ai sign-in (the test chat only, for now).
 */
export const AI_PROVIDERS = ['openai', 'claude'] as const
export type AiProvider = (typeof AI_PROVIDERS)[number]

/**
 * The user's installed Claude Code CLI and its sign-in, read with `claude --version` and `claude auth status`. The app
 * never signs in for the user and never reads credentials; only these fields are kept.
 */
export type ClaudeStatus =
  | { state: 'not_found' }
  | { state: 'signed_out'; version: string | null; source: string }
  | { state: 'signed_in'; version: string | null; source: string; subscription: string | null }
  /** Signed in, but not with a claude.ai subscription (an API key, Console or a cloud provider): not used. */
  | { state: 'rejected'; version: string | null; source: string; authMethod: string | null; apiProvider: string | null }
  | { state: 'error'; detail: string }
  /** Plan 8.2: the user disconnected Claude from this app; their Claude Code sign-in is not touched. */
  | { state: 'disconnected' }
  /** `claude auth login` (the official browser sign-in) is running, started by the user. */
  | { state: 'logging_in' }

export const LANGUAGES = ['en', 'ru'] as const
export type Language = (typeof LANGUAGES)[number]

/** Window appearance; 'system' follows the macOS setting. */
export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

/** One usage window of the ChatGPT plan (e.g. 5 hours, weekly). */
export interface LimitWindow {
  durationMins: number | null
  /** 0–100; 100 = nothing left in this window. */
  usedPercent: number
  resetsAt: string | null
}

/** Plan usage as reported by Codex (`account/rateLimits/read`). */
export interface UsageLimits {
  windows: LimitWindow[]
  /** false = Codex says ordinary use is blocked now; null = not reported. */
  allowed: boolean | null
  /** Set when a limit is reached (Codex's own code). */
  reached: string | null
  planType: string | null
  checkedAt: string
}

export type LimitsState = { state: 'ok'; limits: UsageLimits } | { state: 'error'; message: string } | { state: 'none' }

export interface ResumeInfo {
  /** Uploaded file name; null when the text was typed in the app. */
  fileName: string | null
  uploadedAt: string | null
  /** Set when the text was changed by hand after upload (or typed). */
  editedAt: string | null
  /** Full text used in the search prompt. */
  text: string
}

/** Longest resume text kept (also the limit for extracted text). */
export const RESUME_MAX_CHARS = 60_000

/**
 * Plan 9.1: the resume summary for the search, made by the model on request and edited by the user. Stored apart
 * from the full resume, which stays required. `stale`: the resume changed after the summary was made (or last marked
 * current); the summary is never rewritten on its own.
 */
export interface ResumeSummaryInfo {
  text: string
  /** When the model made it; null when the user wrote it by hand. */
  createdAt: string | null
  /** When the user last edited the text. */
  editedAt: string | null
  /** Model and effort that made it (null = the app's default, or written by hand). */
  model: string | null
  effort: string | null
  stale: boolean
}

/** Longest resume summary kept. */
export const RESUME_SUMMARY_MAX_CHARS = 12_000

/** Plan 9.1: what one summary generation produced (the summary itself is saved in the profile). */
export interface ResumeSummaryResult {
  profile: ProfileData
  /** What the model says it left out on purpose, for the user's review. */
  omitted: string[]
  /** Numbers in the summary that the resume does not contain: shown so the user checks them. */
  unmatchedNumbers: string[]
  /** Plan 9.3: format rules the summary still breaks after one fix (dates, an intro section), for the user's review. */
  formatIssues: string[]
}
/** Longest free-form wishes text kept. */
export const WISHES_MAX_CHARS = 20_000

/** The changed parts of About me, saved together by one Save (plan 7.6); a missing part stays as it is. */
export interface ProfileChanges {
  resumeText?: string
  /** Plan 9.1: the summary as edited by the user; '' removes it. */
  resumeSummary?: string
  preferences?: Preferences
  criteria?: SearchCriteria
}

export interface ProfileData {
  resume: ResumeInfo | null
  /** Plan 9.1: null = no summary saved. */
  resumeSummary: ResumeSummaryInfo | null
  preferences: Preferences
  /** The search rules, edited by the user (plan 7.10: role rules, company restrictions, claims never made). */
  criteria: SearchCriteria
  /** Plan 7.10: "Interesting product domains" saved before the field was removed; history only, never sent. */
  retiredDomains: string[]
  /** Plan 7.10: retired domains offered as interest areas, until the user adds or dismisses them. */
  domainsToOffer: string[]
}

/** The user's own progress with a job. null = not set. */
export const JOB_STATUSES = ['applied', 'interview', 'rejected', 'not_suitable'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export type JobDateField = 'appliedAt' | 'rejectedAt'

export interface JobRow {
  id: number
  company: string
  title: string
  url: string
  techStack: string[]
  status: JobStatus | null
  /** Day the user applied, YYYY-MM-DD. Set automatically on "applied", editable. */
  appliedAt: string | null
  /** Day of the rejection, YYYY-MM-DD (useful to re-apply later). Set automatically on "rejected", editable. */
  rejectedAt: string | null
  /** Added by the user from "Dropped jobs"; not verified by the model. */
  addedManually: boolean
  isDemo: boolean
  firstSeenAt: string
  lastSeenAt: string
  finding: JobFinding
  /** Linked company card; null only for records that could not be linked. */
  companyId: number | null
  /** User interest, 1–5; null = not rated. */
  rating: number | null
  note: string | null
  /** Is the posting real and current; independent of rating and status. */
  validity: JobValidity
  /** "user": set by hand, kept by later searches unless the posting proves otherwise. */
  validitySource: ValiditySource
  validityReason: string | null
  /** Compact brief; null when none could be built. */
  brief: JobBrief | null
  /** Stage 7: salary amounts from the posting and from salary research, each with its basis and sources. */
  salaries: SalaryFact[]
  /** Stage 7: outcome of the last salary research; null = never researched. "insufficient" is not a known salary. */
  salaryResearch: SalaryResearch | null
  /**
   * Stage 8: the latest assessment (rule fit, the model's interest estimate, confirmation); in a run's jobs, the
   * assessment of that run. Null for jobs found before Stage 8 or added by hand.
   */
  assessment: JobAssessment | null
  /** Plan 4.8: added (or last updated) by its URL through an AI check: the link, official page, account, model. */
  importOrigin: JobImportOrigin | null
}

/** A company card. `status` is the interaction status (Known … Excluded, plan 3.10), separate from the rating. */
export interface CompanyRecord {
  id: number
  name: string
  status: CompanyListStatus
  /** "jobs": set automatically from the jobs' application statuses; "manual": by the user; null = initial Known. */
  statusSource: CompanyStatusSource | null
  /** The name is ambiguous: searches never merge it with similar names. Separate from the status. */
  nameAmbiguous: boolean
  /** Reason typed for a status before plan 3.10; kept for history only, never used by searches. */
  legacyReason: string | null
  website: string | null
  product: string | null
  industry: string | null
  productType: string | null
  /** 2–3 plain sentences about the product; null = unknown. */
  description: string | null
  /** Outcome of the last basic-information fill; null = never filled. Completeness is computed from the fields. */
  lastFill: LastFill | null
  facts: CompanyFacts
  factsUpdatedAt: string | null
  note: string | null
  /** User interest, 1–4; null = not rated. */
  rating: number | null
  origin: CompanyOrigin
  isDemo: boolean
  createdAt: string
  updatedAt: string
  /** Jobs linked to this company. */
  jobCount: number
  /** Stage 8: a search found it fitting but without a matching open role; null = not watched. */
  watch: CompanyWatch | null
}

/** Stage 8: why a company is kept for watching, and by which run. */
export interface CompanyWatch {
  reason: string
  at: string
  runId: number | null
}

/** One salary amount with its exact meaning. A market reference is never shown as the employer's offer. */
export interface SalaryFact {
  id: number
  kind: (typeof SALARY_KINDS)[number]
  component: (typeof SALARY_COMPONENTS)[number]
  min: number | null
  max: number | null
  currency: string
  period: (typeof SALARY_PERIODS)[number]
  country: string
  level: string | null
  sources: Source[]
  quote: string
  checkedAt: string
  confidence: (typeof CONFIDENCE)[number] | null
  origin: 'finding' | 'research'
  /** Stage 7: what a researched amount was compared with; null for amounts from a posting. */
  basis: SalaryBasisNote | null
}

/** One saved version of a preference profile. */
export interface PreferenceProfile {
  id: number
  kind: ProfileKind
  version: number
  createdAt: string
  model: string | null
  /** Feedback revision the inputs were read at; differs from the current one = outdated. */
  inputRevision: number
  content: StoredProfileContent
  /** The records as they were when the profile was built, to show what each insight cites. */
  records: (CompanyInput | JobInput)[]
  /** Indexes of preference cards the user switched off (not passed to the search). */
  disabled: number[]
}

export interface PreferenceState {
  kind: ProfileKind
  /** Latest saved version; null until the first successful build. */
  profile: PreferenceProfile | null
  /** Ratings, notes or significant facts changed after the profile's inputs were read. */
  stale: boolean
  /** Rated or noted records available now. */
  inputCount: number
  /** Saved versions of this profile. */
  versionCount: number
  /** Of those (within the size limit): records with only a name and a rating, which cannot support a preference. */
  onlyNameCount: number
  building: boolean
  /**
   * Stage 3.7: what the user manages: their own preferences, then the generated cards of the latest version
   * they did not delete. Their number (switched off included) is limited to MAX_PREFERENCES.
   */
  items: PreferenceItem[]
}

export type PreferenceBuildResult =
  /**
   * changedDuringBuild: the data changed while the model worked; the new version is already outdated.
   * trimmed: cards left out because the user added own preferences during the build and the profile was full.
   */
  | { status: 'built'; profile: PreferenceProfile; changedDuringBuild: boolean; trimmed: number }
  /** The user's own preferences take every place: no model call was made, nothing saved. */
  | { status: 'no_room' }
  /** Nothing rated or noted: no model call was made. */
  | { status: 'no_input' }
  /** Every rated record has only a name (no facts, no note): no model call was made, nothing saved. */
  | { status: 'insufficient'; onlyNameCount: number }

/** A job as seen in one run: new, or already stored before. */
export interface RunJob extends JobRow {
  change: 'new' | 'seen'
  /** Stage 6: for a job found again, the significant changes of its stored facts; empty = nothing changed. */
  updates: JobUpdate[]
}

/** Facts of a stored job whose change counts as significant (plan 6.3). */
export const JOB_UPDATE_FIELDS = ['title', 'liveness', 'locations', 'salary', 'techStack', 'workAuthorization'] as const
export type JobUpdateField = (typeof JOB_UPDATE_FIELDS)[number]

/** One significant change of a job found again: the stored value and the new one, as short text. */
export interface JobUpdate {
  field: JobUpdateField
  from: string
  to: string
}

/** A job a search dropped, with the reason. Kept across runs; can be added to the jobs list by hand. */
export interface DroppedJob {
  id: number
  company: string
  title: string | null
  url: string | null
  reason: RejectedCandidate['reason']
  details: string
  summary: string
  locations: string[]
  techStack: string[]
  firstSeenAt: string
  lastSeenAt: string
  timesSeen: number
  /** Set when the user added it to the jobs list. */
  restoredJobId: number | null
  restoredAt: string | null
  /**
   * The company's card now (by exact normalized name), so the page can tell whether the exclusion that dropped
   * the job still holds and who set it. Null when there is no card.
   */
  companyNow: { id: number; status: CompanyListStatus; statusSource: CompanyStatusSource | null } | null
}

export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted'

export type RunTrigger = 'manual' | 'schedule'

/**
 * Stage 6: why a run stopped. "limit", "exhausted" (nothing more within the rules) and "budget" (the batch limit)
 * end a completed run; the others end it early, keeping what earlier batches saved.
 */
export const STOP_REASONS = ['limit', 'exhausted', 'budget', 'cancelled', 'timeout', 'error', 'interrupted'] as const
export type StopReason = (typeof STOP_REASONS)[number]

/** Stage 6: the short plan of a run, saved before the first batch. Planned, not done: batches record what was done. */
export interface RunPlan {
  /** Directions to explore; empty in automatic mode (the model chooses, the batches record what it chose). */
  directions: string[]
  automatic: boolean
  /** Plan 7.14: a free search — no direction for this run (absent in older plans). */
  free?: boolean
  /** Both discovery paths are part of one search. */
  paths: ('jobs_to_employers' | 'companies_to_roles')[]
  /** Example queries the app derived from the run's roles, areas and countries; the model picks its own. */
  exampleQueries: string[]
  /** The only source the run really has: the web search of the Codex thread. */
  sources: 'web_search'[]
  maxBatches: number
  maxJobs: number
  /** What the previous runs already did: directions and how many queries; empty for the first run. */
  previous: { at: string; directions: string[]; exhausted: string[]; queries: number }[]
}

/** Stage 6: one research batch of a run, as saved after its answer. */
export interface RunBatch {
  n: number
  status: 'running' | 'done' | 'failed' | 'cancelled'
  directions: BatchDirection[]
  queries: string[]
  employersReviewed: string[]
  unknowns: string[]
  /** Candidates the batch reported (jobs and rejected). */
  candidates: number
  /** New jobs accepted from this batch (count towards the limit). */
  accepted: number
  /** Jobs stored from this batch, new or found again. */
  stored: number
  moreToSearch: boolean
  next: string
  /** Stage 8: companies the batch kept for watching (no matching open role). */
  watchCompanies: { company: string; reason: string }[]
  error: string | null
  startedAt: string
  finishedAt: string | null
}

/** Repeat rule of a scheduled search, like a calendar event's "Repeat". */
export type ScheduleKind = 'dates' | 'weekly' | 'biweekly'

export interface ScheduleInput {
  kind: ScheduleKind
  /** kind "dates": one or more days, YYYY-MM-DD. */
  dates: string[]
  /** kind "weekly" / "biweekly": ISO weekdays, 1 = Monday … 7 = Sunday. */
  weekdays: number[]
  /** Local time of day, HH:MM (system time zone). */
  time: string
  /** kind "biweekly": a day in the first active week, YYYY-MM-DD. */
  anchorDate: string | null
  enabled: boolean
  /** Start even if a search ran in the last 2 hours (still never while one is running). */
  runIfRecent: boolean
}

/** What happened when a schedule last came due. */
export type ScheduleResult = 'started' | 'skipped_running' | ErrorCode

export interface Schedule extends ScheduleInput {
  id: number
  createdAt: string
  lastResult: ScheduleResult | null
  lastResultAt: string | null
  lastRunId: number | null
  /** Next launch time (ISO), null if none (e.g. all dates are in the past or the plan is off). */
  nextRunAt: string | null
}

/** Stage 5: what a run was confirmed with (kept in search_directions.brief_json). */
export interface RunLaunch {
  maxJobs: number
  mode: LaunchDirectionMode
  /** The direction text sent; '' = automatic. */
  direction: string
  /** How the run differed from the saved settings. */
  changes: LaunchChange[]
  model: string | null
  effort: string | null
  language: 'en' | 'ru'
  resume: 'included' | 'excluded' | 'none'
  /** Plan 9.1: which resume text was sent and its length; missing for older runs (= the full resume). */
  resumeVariant?: 'full' | 'summary'
  resumeChars?: number
  companyPreferences: number
  jobPreferences: number
  areas: string[]
  blacklist: string[]
  seenJobs: number
}

export interface RunSummary {
  id: number
  /** Stage 5: the confirmed parameters; null for older runs. */
  launch: RunLaunch | null
  status: RunStatus
  trigger: RunTrigger
  /** Plan 8.2: "claude" = the run used the Claude account. */
  adapter: 'codex' | 'claude' | 'fake'
  model: string | null
  startedAt: string
  finishedAt: string | null
  error: string | null
  notes: string | null
  queries: string[]
  /** The exact prompt sent to the model in this run. */
  prompt: string | null
  jobs: RunJob[]
  rejected: RejectedCandidate[]
  /** Stage 6: why the run stopped; null for older runs and a running one. */
  stopReason: StopReason | null
  /** Stage 6: the run ended early (error, stop, timeout, closed app) after at least one saved batch. */
  partial: boolean
  plan: RunPlan | null
  batches: RunBatch[]
  /** Stage 8: companies this run kept for watching, apart from the jobs; companyId null if the card is gone. */
  watch: { companyId: number | null; name: string; reason: string }[]
}

/** A prompt built for a manual search, shown to the user before it is sent. */
export interface PromptPreview {
  id: string
  prompt: string
  /** Size of the JSON schema for the answer, sent alongside the prompt. */
  schemaChars: number
  model: string | null
  createdAt: string
}

export type ChatErrorKind = 'not_logged_in' | 'usage_limit' | 'network' | 'aborted' | 'busy' | 'unknown'

/** Events streamed from main to renderer. */
export type AppEvent =
  | { type: 'text'; itemId: string; text: string }
  | { type: 'web_search'; itemId: string; query: string }
  | { type: 'done'; usage: { input: number; cachedInput: number; output: number; reasoning: number } | null }
  | { type: 'error'; kind: ChatErrorKind; message: string }
  | { type: 'login_url'; url: string }
  | { type: 'search_progress'; key: ProgressKey; detail: string | null }
  /** Sent to every window, for manual and scheduled runs alike. */
  | { type: 'search_started'; trigger: RunTrigger }
  | { type: 'search_finished'; run: RunSummary }
  | { type: 'schedules_changed' }
  | { type: 'limits_changed'; limits: LimitsState }
  /** Plan 8.2: the sign-in page URL printed by `claude auth login`, if it printed one. */
  | { type: 'claude_login_url'; url: string }
  /** Plan 8.2: Claude's subscription limits, as the CLI reported them with the last answer. */
  | { type: 'claude_limits_changed'; limits: LimitsState }
  /** Jobs changed outside a search (e.g. a dropped job was added). */
  | { type: 'jobs_changed' }
  /** Company cards changed (added, rated, status), from any window. */
  | { type: 'companies_changed' }
  /** A preference profile started or finished building, or a new version was saved. */
  | { type: 'preferences_changed' }
  /** Interest areas (Stage 4) were added, changed, switched on/off, deleted or cleared. */
  | { type: 'interest_areas_changed' }
  /** Dropped jobs changed outside a search (cleared, restored). */
  | { type: 'dropped_changed' }
  /** Search history was cleared. */
  | { type: 'history_changed' }
  /** Resume, wishes or search rules changed outside the profile page (cleared). */
  | { type: 'profile_changed' }
  /** A ChatGPT request started (what it is) or the running one ended (null). One at a time. */
  | { type: 'ai_activity'; activity: AiActivity | null }
  /** A job verification started (jobId) or finished (null). */
  | { type: 'job_verify_state'; jobId: number | null }
  /** Progress of the basic-information fill of companies. */
  | { type: 'company_info_state'; state: FillRunState }
  /** Stage 7: progress of the current or last salary research. */
  | { type: 'salary_state'; state: SalaryRunState }
  /** Plan 4.8: an import by URL started (its link) or ended (null). */
  | { type: 'job_import_state'; running: JobImportRunning | null }
  /** Plan 4.8: an import by URL ended; `saved` = a job was added or updated (the link field can be cleared). */
  | { type: 'job_import_finished'; url: string; saved: boolean }
  /** Plan 4.8: the notification center's history changed (an entry added). */
  | { type: 'notifications_changed'; list: AppNotification[] }

export type ChatEvent = Extract<AppEvent, { type: 'text' | 'web_search' | 'done' | 'error' }>

export interface AppInfo {
  /** True when the test adapter replaces Codex: results are demo data. */
  demoMode: boolean
}

export interface AppApi {
  app: {
    info(): Promise<AppInfo>
    /** Tells the main process whether a page holds unsaved changes, so a real quit asks first (plan 7.6). */
    setUnsavedChanges(unsaved: boolean): void
  }
  auth: {
    status(): Promise<AuthStatus>
    /** Opens the ChatGPT sign-in page; resolves when the login process ends. */
    login(): Promise<AuthStatus>
    cancelLogin(): Promise<void>
    logout(): Promise<AuthStatus>
  }
  models: {
    list(): Promise<ModelInfo[]>
  }
  limits: {
    /** Plan usage limits; `refresh` asks Codex again instead of returning the cached value. */
    get(refresh?: boolean): Promise<LimitsState>
  }
  rates: {
    /** Plan 7.16: exchange rates for the approximate salary hint; cached, `force` retries a failed or stale request. */
    get(force?: boolean): Promise<RatesState>
  }
  settings: {
    get(): Promise<ChatSettings>
    /** Saving new settings starts a new chat thread. */
    set(settings: ChatSettings): Promise<ChatSettings>
    getLanguage(): Promise<Language>
    setLanguage(language: Language): Promise<Language>
    /** Plan 8.2: which account the test chat uses; switching sends nothing and needs no new sign-in. */
    getProvider(): Promise<AiProvider>
    setProvider(provider: AiProvider): Promise<AiProvider>
    /** Model and reasoning effort for Claude, kept apart from the ChatGPT ones. */
    getClaudeChat(): Promise<ChatSettings>
    setClaudeChat(settings: ChatSettings): Promise<ChatSettings>
    getTheme(): Promise<Theme>
    /** Applies at once to the whole window, native controls included. */
    setTheme(theme: Theme): Promise<Theme>
  }
  profile: {
    get(): Promise<ProfileData>
    /** Opens a file dialog (PDF, TXT, MD); null when the user cancels. Throws if no text can be extracted. */
    pickResume(): Promise<ProfileData | null>
    removeResume(): Promise<ProfileData>
    /** Saves the resume text as edited by the user (also works without an uploaded file). */
    saveResumeText(text: string): Promise<ProfileData>
    savePreferences(preferences: Preferences): Promise<ProfileData>
    /** Saves the search rules; invalid entries are dropped, lists are trimmed and de-duplicated. */
    saveCriteria(criteria: SearchCriteria): Promise<ProfileData>
    /** One Save of About me (plan 7.6): all changed parts or, if one is refused, none of them. */
    save(changes: ProfileChanges): Promise<ProfileData>
    /** Plan 7.10: adds one retired domain as an interest area (no duplicate) and stops offering it. */
    adoptRetiredDomain(domain: string): Promise<ProfileData>
    /** Plan 7.10: stops offering the retired domains; they stay as history. */
    dismissRetiredDomains(): Promise<ProfileData>
    /**
     * Plan 9.1: makes the resume summary from the saved resume (offline: no web search), with the model and effort
     * chosen in the dialog, and saves it in place of the earlier one. A failure or cancel keeps the earlier summary.
     */
    summarizeResume(choice: {
      model: string | null
      effort: string | null
      /** Plan 8.2: missing = the account selected in the menu. */
      provider?: AiProvider
    }): Promise<ResumeSummaryResult>
    cancelSummary(): Promise<void>
    /** Plan 9.1: the user checked an outdated summary against the changed resume and keeps it as it is. */
    markSummaryCurrent(): Promise<ProfileData>
    /** Plan 9.3: roles and technologies found in the saved original resume (offline). Nothing is saved. */
    importRoles(): Promise<RoleImport>
    cancelImportRoles(): Promise<void>
  }
  search: {
    /** Stage 5: the saved parameters the "Search parameters" dialog opens with. */
    launchState(): Promise<LaunchState>
    /**
     * Validates the dialog's draft into the run's snapshot and builds the prompt from it, without sending it.
     * `fingerprint` (from launchState) reports parallel changes to the saved settings.
     */
    preview(draft: LaunchParams, fingerprint: string): Promise<LaunchPreview>
    /** "Choose directions": one offline model call from the draft; nothing is saved. */
    suggestDirections(draft: LaunchParams): Promise<{ options: DirectionOption[]; optionsFor: string }>
    cancelDirections(): Promise<void>
    /** Writes one block of the draft to the permanent settings; returns the new saved state. */
    saveBlock(block: SavableBlock, draft: LaunchParams): Promise<{ state: LaunchState; notSaved: string[] }>
    /** Sends exactly the previewed prompt; resolves when the run ends (completed, failed or cancelled). */
    start(previewId: string): Promise<RunSummary>
    cancel(): Promise<void>
    isRunning(): Promise<boolean>
    lastRun(): Promise<RunSummary | null>
  }
  /** Clearing data on the user's request (Stage 3.9). */
  data: {
    /** How much each part holds now. */
    summary(): Promise<DataSummary>
    /** Clears one part (or `all`); refused with E:dataBusy while a ChatGPT task touching it runs. */
    clear(part: DataPart): Promise<DataSummary>
  }
  dropped: {
    /**
     * Lifts the user's own exclusion of a company and returns the chosen dropped jobs of it to the jobs list.
     * Refused (E:notManualExclusion) when the status was not set by hand.
     */
    liftCompanyExclusion(companyId: number, droppedIds: number[]): Promise<DroppedJob[]>
    list(): Promise<DroppedJob[]>
    /** Adds the dropped job to "Found jobs" (marked as added manually). */
    restore(id: number): Promise<DroppedJob[]>
  }
  schedules: {
    list(): Promise<Schedule[]>
    create(input: ScheduleInput): Promise<Schedule[]>
    update(id: number, input: ScheduleInput): Promise<Schedule[]>
    remove(id: number): Promise<Schedule[]>
  }
  jobs: {
    /** Deletes one found job with its feedback, brief and salary facts (Stage 3.9). */
    delete(id: number): Promise<void>
    list(): Promise<JobRow[]>
    setStatus(id: number, status: JobStatus | null): Promise<JobRow[]>
    /** date = YYYY-MM-DD or null to clear. */
    setDate(id: number, field: JobDateField, date: string | null): Promise<JobRow[]>
    /** User interest 1–5; null clears it. Independent of status, validity and the company's rating. */
    setRating(id: number, rating: number | null): Promise<JobRow[]>
    /** Why this rating; empty clears it. */
    setNote(id: number, note: string | null): Promise<JobRow[]>
    setValidity(id: number, validity: JobValidity, reason: string | null): Promise<JobRow[]>
    /** Verifies a job added by hand: opens its link and checks it against the profile. Saves the record. */
    verify(id: number): Promise<{ jobs: JobRow[]; notes: string }>
    /** The job being verified now, or null. */
    verifyState(): Promise<number | null>
    cancelVerify(): Promise<void>
    /** Plan 4.8: checks a job link (E:badJobUrl otherwise): the stored job it points to, what the profile lacks. */
    checkImport(url: string): Promise<JobImportCheck>
    /**
     * Plan 4.8: starts adding (or updating) one job from its link with the chosen account and model. Resolves once the
     * task is accepted; its result goes to the notification center and the jobs list.
     */
    import(
      url: string,
      choice: { provider: AiProvider; model: string | null; effort: string | null }
    ): Promise<{ url: string }>
    /** The import running now, or null. */
    importState(): Promise<JobImportRunning | null>
    cancelImport(): Promise<void>
  }
  preferences: {
    /** Both profiles: latest version, whether it is outdated, how many records are rated now. */
    state(): Promise<PreferenceState[]>
    /** Builds a new version from stored ratings only, with web access switched off. */
    build(kind: ProfileKind): Promise<PreferenceBuildResult>
    cancel(): Promise<void>
    /** Deletes all saved versions of one profile. Ratings and notes stay. Refused while a build runs. */
    clear(kind: ProfileKind): Promise<{ deleted: number }>
    /** Switches one preference card of a saved version on or off. Does not make the profile outdated. */
    setEnabled(profileId: number, index: number, enabled: boolean): Promise<void>
    /** Deletes a generated card: hidden now and not brought back by a rebuild. Frees a place. */
    dismiss(profileId: number, index: number): Promise<void>
    /** Adds the user's own preference, switched on; no model call. Refused when the profile is full. */
    addCustom(kind: ProfileKind, text: string, direction: PreferenceDirection): Promise<void>
    updateCustom(id: number, text: string, direction: PreferenceDirection): Promise<void>
    setCustomEnabled(id: number, enabled: boolean): Promise<void>
    deleteCustom(id: number): Promise<void>
  }
  interestAreas: {
    /** The user's interest areas (Stage 4), oldest first, switched-off ones included. */
    list(): Promise<InterestArea[]>
    /** Adds the user's own area, switched on; no model call. A duplicate name is refused (E:interestAreaExists). */
    add(input: InterestAreaInput): Promise<InterestArea[]>
    /** Changes name, description and examples; marks the area as edited. */
    update(id: number, input: InterestAreaInput): Promise<InterestArea[]>
    /** Switched-off areas stay saved and are not passed to the search. */
    setActive(id: number, active: boolean): Promise<InterestArea[]>
    remove(id: number): Promise<InterestArea[]>
    /** Suggestions waiting for the user's choice, and whether a suggestion request is running (4.2–4.3). */
    suggestState(): Promise<InterestAreaSuggestState>
    /** "Suggest areas from my experience": web access off, up to five suggestions, nothing saved by itself. */
    suggest(): Promise<InterestAreaSuggestResult>
    cancelSuggest(): Promise<void>
    /**
     * Saves the ticked suggestions (indexes into the list made at `at`) as Generated areas, switched on.
     * A list that is no longer shown is refused (E:areaSuggestionGone); names already saved are skipped.
     */
    pickSuggestions(at: string, indexes: number[]): Promise<{ added: number; skipped: number }>
    dismissSuggestions(): Promise<void>
  }
  companies: {
    list(): Promise<CompanyRecord[]>
    /** Deletes one company card (Stage 3.9); its jobs stay and lose the link. */
    delete(id: number): Promise<void>
    /** Adds a company by name only; no website needed, nothing is looked up. */
    add(name: string): Promise<CompanyRecord[]>
    /** User interest 1–4; null clears it. Never changes the list status. */
    setRating(id: number, rating: number | null): Promise<CompanyRecord[]>
    setNote(id: number, note: string | null): Promise<CompanyRecord[]>
    /** Interaction status set by hand ("known" returns the company to the initial state). No reason is asked. */
    setListStatus(id: number, status: CompanyListStatus): Promise<CompanyRecord[]>
    /** Marks the name as ambiguous (never merged with similar names) or clears the mark. */
    setNameAmbiguous(id: number, ambiguous: boolean): Promise<CompanyRecord[]>
    /** Plan 7.17: picks which organisation an ambiguous name means: one of the last lookup's candidates, by index. */
    chooseCandidate(id: number, index: number): Promise<CompanyRecord[]>
    /** Basic information typed in by the user; an empty value clears the field. */
    setBasicInfo(id: number, values: Partial<BasicValues>): Promise<CompanyRecord[]>
  }
  /** Plan 4.8: warnings and errors of finished AI tasks in this run of the app, oldest first. */
  notifications: {
    list(): Promise<AppNotification[]>
    /** Removes one entry from the history (its ×); returns what is left. */
    dismiss(id: number): Promise<AppNotification[]>
  }
  ai: {
    /** The ChatGPT request running now (search, preferences, company fill, job check, chat), or null. */
    current(): Promise<AiActivity | null>
  }
  companyInfo: {
    /**
     * Which selected companies would be researched and which skipped; no model call. With `updateExisting`
     * complete companies are researched too.
     */
    plan(ids: number[], updateExisting: boolean): Promise<FillPlan>
    /**
     * Fills the missing basic fields of the selected companies with a short web lookup each. With
     * `updateExisting` it also researches complete companies and replaces basic fields and stack with valid new
     * values; notes, ratings and statuses never change.
     */
    /** Plan 8.2: `provider` missing = the account selected in the menu. */
    fill(
      ids: number[],
      model: string | null,
      effort: string | null,
      updateExisting: boolean,
      provider?: AiProvider
    ): Promise<FillRunState>
    state(): Promise<FillRunState>
    cancel(): Promise<void>
  }
  /** Stage 7: expected salary of queued jobs (plan 7.14: the salary lookup queue). */
  salary: {
    /**
     * Which queued jobs would be researched and which skipped (salary already known, unless `refresh`); no model
     * call.
     */
    plan(ids: number[], refresh: boolean): Promise<SalaryPlan>
    /**
     * Researches published pay for the queued jobs without salary information, one web lookup each; with `refresh`
     * also those whose salary is known (kept until a new answer finds amounts).
     */
    fill(
      ids: number[],
      model: string | null,
      effort: string | null,
      refresh: boolean,
      provider?: AiProvider
    ): Promise<SalaryRunState>
    state(): Promise<SalaryRunState>
    cancel(): Promise<void>
  }
  claude: {
    /** The CLI and its sign-in; `refresh` checks again instead of returning the last result. No model request. */
    status(refresh?: boolean): Promise<ClaudeStatus>
    /**
     * Starts the official `claude auth login` (browser sign-in) on the user's click; resolves with the new status when
     * it ends. The app never sees credentials.
     */
    login(): Promise<ClaudeStatus>
    cancelLogin(): Promise<void>
    /** Stops or resumes this app's use of Claude; the user's Claude Code sign-in is not changed. */
    setConnected(connected: boolean): Promise<ClaudeStatus>
    /** The models the CLI accepts by alias, with their reasoning levels. */
    models(): Promise<ModelInfo[]>
    /**
     * Claude's subscription limits from the last answer (the CLI reports them only with a request; nothing is read
     * otherwise). `none` until the first answer, and once every reported window has reset.
     */
    limits(): Promise<LimitsState>
  }
  chat: {
    send(text: string): Promise<void>
    abort(): Promise<void>
    reset(): Promise<void>
  }
  /** Returns a subscription id; functions are not passed back across the context bridge. */
  onEvent(listener: (event: AppEvent) => void): number
  offEvent(id: number): void
}
