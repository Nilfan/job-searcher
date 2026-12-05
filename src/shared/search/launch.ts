/**
 * Stage 5: the parameters of one manual search, edited in the "Search parameters" dialog before it starts.
 * Shared by main and renderer (no zod here; main validates with its own schema).
 *
 * The dialog opens with the saved values (`saved`), the user edits a copy (the draft). Edits apply to this run
 * only, unless the user saves a block to the permanent settings. Main validates the draft into one snapshot:
 * the brief, the prompt, the local checks (blacklist, countries) and the run record all come from it.
 */
import type { CompanyListStatus, Currency, SearchCriteria } from './request'
import { isBlacklisted } from './request'
import type { PreferenceDirection } from './preference-constants'
import type { AiProvider } from '../types'

/** Jobs to find and verify before the research stops. Not a display limit; fewer (also zero) is fine. */
export const DEFAULT_MAX_JOBS = 5
export const MAX_MAX_JOBS = 20
/** "Choose directions": at most this many options per model answer. */
export const MAX_DIRECTION_OPTIONS = 5
export const MAX_DIRECTION_TEXT = 1000
/** Recent directions shown (and, when switched on, sent) as history. */
export const DIRECTION_HISTORY = 5

/**
 * Plan 7.14 adds "free": no direction for this run at all. The model neither gets nor picks one; the search rests on
 * the resume, the ratings and the preferences built from them, and the other parameters. Picked options and the own
 * text stay in the draft (switching back restores them) but are never sent.
 */
export type LaunchDirectionMode = 'auto' | 'choose' | 'custom' | 'free'

/** Plan 9.1: which resume text a run sends: the full resume or its summary. */
export type ResumeVariant = 'full' | 'summary'

/**
 * Plan 7.11: the resume is part of every run; its text may be edited for one run, never left out. Plan 9.1: the run
 * sends either the full text or the saved summary (`variant`); the full text stays required either way, and only
 * the chosen text reaches the prompt.
 */
export interface LaunchResume {
  /** The full resume text. */
  text: string
  fileName: string | null
  /** The text differs from the uploaded file (edited in the app before, or for this run). */
  edited: boolean
  /** Not a saved setting: every dialog starts with "full". */
  variant: ResumeVariant
  /** The saved summary, its text editable for this run; null = none saved (the summary cannot be chosen). */
  summary: { text: string; stale: boolean } | null
}

/** The resume text this run sends: the summary when chosen, else the full text. */
export function sentResumeText(resume: LaunchResume): string {
  return resume.variant === 'summary' ? (resume.summary?.text ?? '') : resume.text
}

/** One preference as this run will use it. */
export interface LaunchPreference {
  /** "g:<profileId>:<index>", "c:<customId>" or "r:<n>" (added for this run only). */
  key: string
  /** "run": written in the dialog for this run only. */
  origin: 'generated' | 'custom' | 'run'
  title: string
  /** The text the search gets. A changed text marks the entry "changed for this run". */
  text: string
  direction: PreferenceDirection
  enabled: boolean
  /** What is saved; null for entries added for this run. */
  saved: { text: string; direction: PreferenceDirection; enabled: boolean } | null
  /** Generated only: the model's own explanation and how sure it was; never changed by an edit. */
  basis: string | null
  tentative: boolean
}

export interface LaunchPreferenceBlock {
  /** Switch for the whole profile in this run. */
  use: boolean
  /** A built profile exists (generated cards may be missing even then: all deleted). */
  built: boolean
  /** Ratings changed since the profile was built. */
  stale: boolean
  items: LaunchPreference[]
}

export interface LaunchArea {
  /** "a:<id>" for a saved area, "r:<n>" for one added for this run. */
  key: string
  name: string
  description: string
  examples: string[]
  origin: 'custom' | 'generated' | 'run'
  enabled: boolean
  saved: { name: string; description: string; examples: string[]; enabled: boolean } | null
}

/** A company as the search gets it (every saved company is at least "known", plan 3.10). */
export interface LaunchCompany {
  name: string
  status: CompanyListStatus
  ambiguousName: boolean
  /**
   * Left out of this run: its jobs are dropped. In the saved settings (and so in scheduled runs) only "Rejected
   * me" and "Excluded" are; the dialog starts with every known company ticked (plan 4.7). A run-only choice: the
   * company status in the database never changes.
   */
  excluded: boolean
  /** Typed in the dialog for this run only: not a saved company. */
  addedForRun: boolean
}

export interface LaunchSeenJob {
  company: string
  title: string
  url: string
  atsJobId: string | null
}

export interface DirectionOption {
  title: string
  /** Products and tasks to look for. */
  what: string
  roles: string
  /** Why it fits: which enabled preference, area or resume fact. */
  basis: string
  /** Hard rules this option may run into; the user decides, the model never relaxes a rule. */
  conflicts: string[]
}

export interface LaunchDirection {
  mode: LaunchDirectionMode
  /** "custom": the user's own direction for this run. Never written into the saved preferences. */
  text: string
  /** "choose": the options last suggested, and which of them the user picked. */
  options: DirectionOption[]
  picked: number[]
  /** `directionInputs(params)` when the options were made; options for other inputs need a refresh. */
  optionsFor: string | null
}

export interface LaunchHistoryItem {
  at: string
  mode: LaunchDirectionMode
  text: string
  /**
   * Stage 6: what that run's batches actually did (compact): the directions with their outcome, a few of the
   * queries and the employers looked at. Empty for runs before Stage 6 or without a saved batch.
   */
  done?: { directions: { text: string; outcome: string; reason: string }[]; queries: string[]; employers: string[] }
}

/** Stage 6: the prompt lists at most this many stored roles (the latest); local de-duplication uses all of them. */
export const MAX_PROMPT_SEEN_JOBS = 150
/** Stage 6: per earlier run, the history sends at most this many queries, employers and directions. */
export const HISTORY_QUERIES = 12
export const HISTORY_EMPLOYERS = 20
export const HISTORY_DIRECTIONS = 6
/**
 * Stage 6: a prompt longer than this is refused before it is sent (nothing is cut silently). The resume and the
 * wishes have their own limits; this catches what is left: very long lists.
 */
export const MAX_PROMPT_CHARS = 150_000

export interface LaunchParams {
  maxJobs: number
  /** null: no resume is saved. */
  resume: LaunchResume | null
  countries: string[]
  minSalary: number | null
  currency: Currency
  wishes: string
  criteria: SearchCriteria
  companies: LaunchCompany[]
  companyPreferences: LaunchPreferenceBlock
  jobPreferences: LaunchPreferenceBlock
  areas: { use: boolean; items: LaunchArea[] }
  /** Stored roles, so the model does not report them as new. Local de-duplication always uses the database. */
  seenJobs: { include: boolean; items: LaunchSeenJob[] }
  history: { include: boolean; items: LaunchHistoryItem[] }
  direction: LaunchDirection
  /**
   * Plan 8.2: the account this run uses (default: the one selected in the menu). The model and effort belong to it;
   * null = that account's model and effort from the settings.
   */
  provider: AiProvider
  model: string | null
  effort: string | null
  language: 'en' | 'ru'
}

/** What the dialog opens with: the saved values, the starting draft, and a fingerprint to notice parallel changes. */
export interface LaunchState {
  saved: LaunchParams
  /** The draft a new dialog starts from: the saved values with every known company excluded (plan 4.7). */
  initial: LaunchParams
  fingerprint: string
}

/** The starting draft of the dialog (plan 4.7): every known company is left out of the run until unticked. */
export function initialDraft(saved: LaunchParams): LaunchParams {
  return { ...structuredClone(saved), companies: saved.companies.map((c) => ({ ...c, excluded: true })) }
}

/** A validated draft, ready to confirm. */
export interface LaunchPreview {
  id: string
  /** The normalized snapshot: the brief is drawn from it, the prompt was built from it. */
  params: LaunchParams
  prompt: string
  schemaChars: number
  /** Model of the run; null = the app's default. */
  model: string | null
  createdAt: string
  /** The saved settings changed after the dialog opened; the draft is not replaced by them. */
  savedChanged: boolean
}

export const LAUNCH_BLOCKS = [
  'run',
  'direction',
  'resume',
  'wishes',
  'rules',
  'companies',
  'companyPreferences',
  'jobPreferences',
  'areas',
  'history'
] as const
export type LaunchBlock = (typeof LAUNCH_BLOCKS)[number]

/** Blocks whose draft can be written to the permanent settings with "Save to my settings". */
export const SAVABLE_BLOCKS = [
  'resume',
  'wishes',
  'rules',
  'companyPreferences',
  'jobPreferences',
  'areas'
] as const satisfies readonly LaunchBlock[]
export type SavableBlock = (typeof SAVABLE_BLOCKS)[number]

/** One difference of the draft from the saved settings, translated in the renderer as `launch.change.<kind>`. */
export interface LaunchChange {
  block: LaunchBlock
  kind:
    | 'maxJobs'
    | 'model'
    | 'language'
    | 'resumeOff'
    | 'resumeEdited'
    | 'resumeVariant'
    | 'summaryEdited'
    | 'countries'
    | 'salary'
    | 'currency'
    | 'wishes'
    | 'ruleAdded'
    | 'ruleRemoved'
    | 'banLifted'
    | 'banAdded'
    | 'companiesExcluded'
    | 'companyAllowed'
    | 'profileOff'
    | 'prefOff'
    | 'prefOn'
    | 'prefEdited'
    | 'prefAdded'
    | 'areasOff'
    | 'areaOff'
    | 'areaOn'
    | 'areaEdited'
    | 'areaAdded'
    | 'seenOff'
    | 'historyOff'
  detail: string
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const listDiff = (from: string[], to: string[]) => {
  const key = (s: string) => s.trim().toLowerCase()
  const a = new Set(from.map(key))
  const b = new Set(to.map(key))
  return { added: to.filter((x) => !a.has(key(x))), removed: from.filter((x) => !b.has(key(x))) }
}

/**
 * How the draft differs from the saved settings: shown next to each block, in the brief before confirming, and
 * kept with the run. Removed rules and lifted bans are listed one by one, so nothing is lifted silently.
 */
export function launchChanges(saved: LaunchParams, draft: LaunchParams): LaunchChange[] {
  const out: LaunchChange[] = []
  const push = (block: LaunchBlock, kind: LaunchChange['kind'], detail = '') => out.push({ block, kind, detail })

  if (draft.maxJobs !== saved.maxJobs) push('run', 'maxJobs', String(draft.maxJobs))
  if (draft.provider !== saved.provider || draft.model !== saved.model || draft.effort !== saved.effort)
    push(
      'run',
      'model',
      [draft.provider === 'claude' ? 'Claude' : 'ChatGPT', draft.model, draft.effort].filter(Boolean).join(' · ')
    )
  if (draft.language !== saved.language) push('run', 'language', draft.language)

  if (saved.resume && draft.resume) {
    if (draft.resume.text.trim() !== saved.resume.text.trim()) push('resume', 'resumeEdited')
    // Plan 9.1: the saved settings always mean the full resume; choosing the summary is a change of this run.
    if (draft.resume.variant !== saved.resume.variant) push('resume', 'resumeVariant', draft.resume.variant)
    if (
      draft.resume.summary &&
      saved.resume.summary &&
      draft.resume.summary.text.trim() !== saved.resume.summary.text.trim()
    )
      push('resume', 'summaryEdited')
  }

  if (!same([...draft.countries].sort(), [...saved.countries].sort()))
    push('wishes', 'countries', draft.countries.join(', '))
  if (draft.minSalary !== saved.minSalary)
    push('wishes', 'salary', draft.minSalary === null ? '' : String(draft.minSalary))
  if (draft.currency !== saved.currency) push('wishes', 'currency', draft.currency)
  if (draft.wishes.trim() !== saved.wishes.trim()) push('wishes', 'wishes')

  const s = saved.criteria.hard as unknown as Record<string, string[]>
  const d = draft.criteria.hard as unknown as Record<string, string[]>
  for (const list of Object.keys(s)) {
    const { added, removed } = listDiff(s[list] ?? [], d[list] ?? [])
    for (const x of added) push('rules', 'ruleAdded', `${list}: ${x}`)
    for (const x of removed) push('rules', 'ruleRemoved', `${list}: ${x}`)
  }

  // Compared with the other side's own marks (not with statuses), so the dialog's starting draft is not an edit.
  const before = new Map(saved.companies.map((c) => [c.name.toLowerCase(), c.excluded]))
  let excluded = 0
  for (const c of draft.companies) {
    const was = before.get(c.name.toLowerCase())
    if (was === undefined || c.addedForRun) {
      if (c.excluded) push('companies', 'banAdded', c.name)
    } else if (was && !c.excluded) push('companies', isBlacklisted(c.status) ? 'banLifted' : 'companyAllowed', c.name)
    else if (!was && c.excluded) excluded++
  }
  // Companies newly left out of this run: one entry with the count, not one per company.
  if (excluded) push('companies', 'companiesExcluded', String(excluded))

  for (const block of ['companyPreferences', 'jobPreferences'] as const) {
    const b = draft[block]
    if (!b.use && saved[block].use) push(block, 'profileOff')
    for (const p of b.items) {
      if (!p.saved) push(block, 'prefAdded', p.text)
      else {
        if (p.enabled !== p.saved.enabled) push(block, p.enabled ? 'prefOn' : 'prefOff', p.title)
        if (p.text !== p.saved.text || p.direction !== p.saved.direction) push(block, 'prefEdited', p.title)
      }
    }
  }

  if (!draft.areas.use && saved.areas.use) push('areas', 'areasOff')
  for (const a of draft.areas.items) {
    if (!a.saved) push('areas', 'areaAdded', a.name)
    else {
      if (a.enabled !== a.saved.enabled) push('areas', a.enabled ? 'areaOn' : 'areaOff', a.name)
      if (a.name !== a.saved.name || a.description !== a.saved.description || !same(a.examples, a.saved.examples))
        push('areas', 'areaEdited', a.name)
    }
  }

  if (!draft.seenJobs.include && saved.seenJobs.include) push('history', 'seenOff')
  if (!draft.history.include && saved.history.include) push('history', 'historyOff')
  return out
}

/** Companies whose jobs are dropped in this run: exactly the ticked ones. */
export function runBlacklist(params: Pick<LaunchParams, 'companies'>): LaunchCompany[] {
  return params.companies.filter((c) => c.excluded)
}

/** Preferences the search gets: the block is switched on and the entry is enabled. */
export function usedPreferences(block: LaunchPreferenceBlock): LaunchPreference[] {
  return block.use ? block.items.filter((p) => p.enabled && p.text.trim()) : []
}

export function usedAreas(params: Pick<LaunchParams, 'areas'>): LaunchArea[] {
  return params.areas.use ? params.areas.items.filter((a) => a.enabled && a.name.trim()) : []
}

/**
 * The inputs that suggested directions depend on. Options made for other inputs are marked "needs a refresh"
 * (plan 5.4); the limit, model, companies and seen jobs do not change what directions fit.
 */
export function directionInputs(p: LaunchParams): string {
  return JSON.stringify([
    p.resume ? sentResumeText(p.resume) : null,
    p.wishes,
    p.countries,
    p.criteria,
    usedPreferences(p.companyPreferences).map((x) => [x.text, x.direction]),
    usedPreferences(p.jobPreferences).map((x) => [x.text, x.direction]),
    usedAreas(p).map((a) => [a.name, a.description, a.examples]),
    p.history.include ? p.history.items.map((h) => h.text) : []
  ])
}

/**
 * Cold start (plan 4.5): "automatic" with no switched-on preference, interest area or own direction would be an
 * undirected search. The dialog does not start it and offers the three ways to give it a direction instead.
 */
export function needsDirection(p: LaunchParams): boolean {
  return (
    p.direction.mode === 'auto' &&
    usedPreferences(p.companyPreferences).length === 0 &&
    usedPreferences(p.jobPreferences).length === 0 &&
    usedAreas(p).length === 0
  )
}

/** Hard rules a switched-on interest area may run into (plan 4.4): the same word check as for the direction. */
export function areaConflicts(
  area: Pick<LaunchArea, 'name' | 'description' | 'examples'>,
  hard: SearchCriteria['hard']
) {
  return directionConflicts([area.name, area.description, ...area.examples].join(' '), hard)
}

/** The direction text this run uses, or '' for "automatic" and "free". */
export function directionText(d: LaunchDirection): string {
  if (d.mode === 'custom') return d.text.trim()
  if (d.mode === 'choose')
    return d.picked
      .map((i) => d.options[i])
      .filter(Boolean)
      .map((o) => `${o.title}: ${o.what}${o.roles ? ` (roles: ${o.roles})` : ''}`)
      .join('\n')
  return ''
}

/**
 * Hard rules a direction text runs into: an excluded domain, role type or seniority named in it. A plain word
 * check, shown as a warning; the user changes the direction or the rule, nothing is relaxed on its own.
 */
export function directionConflicts(text: string, hard: SearchCriteria['hard']): string[] {
  const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  const hit = (rule: string) => {
    const w = rule
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
    return w.length > 1 && words.includes(` ${w} `)
  }
  return [
    ...hard.excludedDomains.filter(hit),
    ...hard.excludedRoleTypes.filter(hit),
    ...hard.excludedSeniority.filter(hit)
  ]
}
