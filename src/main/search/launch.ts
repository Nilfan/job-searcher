import { createHash } from 'node:crypto'
import { appError } from '../../shared/errors'
import { normalizeGeography } from '../../shared/search/countries'
import {
  DEFAULT_MAX_JOBS,
  DIRECTION_HISTORY,
  MAX_DIRECTION_OPTIONS,
  MAX_DIRECTION_TEXT,
  MAX_MAX_JOBS,
  MAX_PROMPT_SEEN_JOBS,
  directionText,
  runBlacklist,
  sentResumeText,
  usedAreas,
  usedPreferences,
  type DirectionOption,
  type LaunchArea,
  type LaunchCompany,
  type LaunchDirectionMode,
  type LaunchParams,
  type LaunchPreference,
  type LaunchPreferenceBlock,
  type LaunchResume,
  type SavableBlock
} from '../../shared/search/launch'
import {
  MAX_AREA_DESCRIPTION_LENGTH,
  MAX_AREA_EXAMPLE_LENGTH,
  MAX_AREA_EXAMPLES,
  MAX_AREA_NAME_LENGTH
} from '../../shared/search/interest-areas'
import { MAX_CUSTOM_PREFERENCE_LENGTH } from '../../shared/search/preference-constants'
import type { ProfileKind } from '../../shared/search/feedback'
import {
  COMPANY_LIST_STATUSES,
  CURRENCIES,
  isBlacklisted,
  type CompanyListEntry,
  type SearchRequest
} from '../../shared/search/request'
import {
  AI_PROVIDERS,
  RESUME_MAX_CHARS,
  RESUME_SUMMARY_MAX_CHARS,
  WISHES_MAX_CHARS,
  type AiProvider
} from '../../shared/types'
import { companyKey, type AppDb } from '../db'
import { normalizeCriteria } from './criteria'

/** Settings that are not in the database: the model of the run and the language of the answer. */
export interface LaunchDefaults {
  /** Plan 8.2: the account selected in the menu, with its own model and effort. */
  provider: AiProvider
  model: string | null
  effort: string | null
  language: 'en' | 'ru'
}

function preferenceBlock(db: AppDb, kind: ProfileKind): LaunchPreferenceBlock {
  const profile = db.latestPreferenceProfile(kind)
  const items = db.preferenceItems(kind).map((x): LaunchPreference => {
    if (x.origin === 'custom')
      return {
        key: `c:${x.custom.id}`,
        origin: 'custom',
        title: x.custom.text,
        text: x.custom.text,
        direction: x.custom.direction,
        enabled: x.enabled,
        saved: { text: x.custom.text, direction: x.custom.direction, enabled: x.enabled },
        basis: null,
        tentative: false
      }
    return {
      key: `g:${x.profileId}:${x.index}`,
      origin: 'generated',
      title: x.card.title,
      text: x.card.conclusion,
      direction: x.card.direction,
      enabled: x.enabled,
      saved: { text: x.card.conclusion, direction: x.card.direction, enabled: x.enabled },
      basis: x.card.explanation,
      tentative: x.card.tentative
    }
  })
  return {
    use: true,
    built: profile !== null,
    stale: profile !== null && profile.inputRevision !== db.feedbackRevision(kind),
    items
  }
}

/**
 * The parameters a search would use now, read from the database: what the dialog opens with, and what a
 * scheduled run uses (plan 5.5: one-off edits of the dialog never reach schedules). No hidden defaults:
 * everything comes from the user's saved data.
 */
export function savedLaunchParams(db: AppDb, defaults: LaunchDefaults): LaunchParams {
  const profile = db.getProfile()
  const resume = db.getResume()
  const summary = db.getProfile().resumeSummary
  return {
    maxJobs: DEFAULT_MAX_JOBS,
    // Plan 9.1: every dialog (and every scheduled run) starts with the full resume.
    resume: resume
      ? {
          text: resume.text,
          fileName: resume.fileName,
          edited: resume.edited,
          variant: 'full',
          summary: summary ? { text: summary.text, stale: summary.stale } : null
        }
      : null,
    countries: profile.preferences.countries,
    minSalary: profile.preferences.minSalary,
    currency: profile.preferences.currency,
    wishes: profile.preferences.wishes,
    criteria: profile.criteria,
    companies: db.listCompanies().map((c) => ({
      name: c.name,
      status: c.status,
      ambiguousName: c.ambiguousName === true,
      excluded: isBlacklisted(c.status),
      addedForRun: false
    })),
    companyPreferences: preferenceBlock(db, 'company'),
    jobPreferences: preferenceBlock(db, 'job'),
    areas: {
      use: true,
      items: db.listInterestAreas().map((a): LaunchArea => ({
        key: `a:${a.id}`,
        name: a.name,
        description: a.description,
        examples: a.examples,
        origin: a.origin,
        enabled: a.active,
        saved: { name: a.name, description: a.description, examples: a.examples, enabled: a.active }
      }))
    },
    seenJobs: { include: true, items: db.seenJobs() },
    history: { include: true, items: db.recentDirections(DIRECTION_HISTORY) },
    direction: { mode: 'auto', text: '', options: [], picked: [], optionsFor: null },
    provider: defaults.provider,
    model: defaults.model,
    effort: defaults.effort,
    language: defaults.language
  }
}

/** Short hash of the saved parameters: a different value means the saved settings changed meanwhile. */
export function launchFingerprint(params: LaunchParams): string {
  return createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 16)
}

// ---- validating a draft from the renderer ----

const obj = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')
const bool = (x: unknown) => x === true
const strings = (x: unknown, max: number, maxItems: number) =>
  [
    ...new Set(
      arr(x)
        .map((v) => str(v, max))
        .filter(Boolean)
    )
  ].slice(0, maxItems)
const direction = (x: unknown) => (x === 'less' ? 'less' : 'more') as 'more' | 'less'

function savedOf<T>(x: unknown, read: (v: Record<string, unknown>) => T): T | null {
  return x && typeof x === 'object' ? read(obj(x)) : null
}

function preferenceBlockFrom(x: unknown): LaunchPreferenceBlock {
  const v = obj(x)
  const items = arr(v.items)
    .slice(0, 60)
    .map((raw, n): LaunchPreference => {
      const p = obj(raw)
      const origin = p.origin === 'generated' || p.origin === 'custom' ? p.origin : 'run'
      const text = str(p.text, MAX_CUSTOM_PREFERENCE_LENGTH)
      return {
        key: origin === 'run' ? `r:${n}` : str(p.key, 60),
        origin,
        title: str(p.title, 300) || text,
        text,
        direction: direction(p.direction),
        enabled: bool(p.enabled),
        saved:
          origin === 'run'
            ? null
            : savedOf(p.saved, (s) => ({
                text: str(s.text, MAX_CUSTOM_PREFERENCE_LENGTH),
                direction: direction(s.direction),
                enabled: bool(s.enabled)
              })),
        basis: origin === 'generated' ? str(p.basis, 2000) || null : null,
        tentative: origin === 'generated' && bool(p.tentative)
      }
    })
  return { use: bool(v.use), built: bool(v.built), stale: bool(v.stale), items }
}

function companiesFrom(x: unknown): LaunchCompany[] {
  const seen = new Set<string>()
  const out: LaunchCompany[] = []
  for (const raw of arr(x)) {
    const c = obj(raw)
    const name = str(c.name, 200)
    const key = companyKey(name)
    if (!name || !key || seen.has(key)) continue
    seen.add(key)
    const addedForRun = bool(c.addedForRun)
    const status = COMPANY_LIST_STATUSES.find((s) => s === c.status) ?? 'known'
    out.push({
      name,
      status,
      ambiguousName: bool(c.ambiguousName),
      excluded: bool(c.excluded),
      addedForRun
    })
  }
  return out
}

function optionFrom(x: unknown): DirectionOption {
  const o = obj(x)
  return {
    title: str(o.title, 200),
    what: str(o.what, 600),
    roles: str(o.roles, 300),
    basis: str(o.basis, 600),
    conflicts: strings(o.conflicts, 200, 10)
  }
}

/**
 * Validates the draft sent by the dialog into the run's snapshot. Values are cleaned and limited like the
 * saved settings; a draft that cannot run is refused with a readable error (no silent fallback to the saved
 * value). `saved` supplies only what the draft cannot change: the resume file name.
 */
export function normalizeLaunchParams(input: unknown, saved: LaunchParams, forRun = true): LaunchParams {
  const v = obj(input)
  const maxJobs = v.maxJobs
  const maxJobsOk = typeof maxJobs === 'number' && Number.isInteger(maxJobs) && maxJobs >= 1 && maxJobs <= MAX_MAX_JOBS
  if (!maxJobsOk && forRun) throw appError('badMaxJobs', String(MAX_MAX_JOBS))

  // Plan 7.11: the resume is part of every run; only its text can be edited for one run. The former way to leave
  // it out ("include": false) is refused, not ignored.
  const r = obj(v.resume)
  if (r.include === false) throw appError('resumeRequired')
  // Plan 9.1: the summary can be chosen only when one is saved; its text may be edited for this run. The staleness
  // mark comes from the saved summary, never from the draft.
  const rs = obj(r.summary)
  const savedSummary = saved.resume?.summary ?? null
  const resume: LaunchResume | null =
    v.resume && typeof v.resume === 'object'
      ? {
          text: typeof r.text === 'string' ? r.text.replace(/\r\n?/g, '\n').trim() : '',
          fileName: saved.resume?.fileName ?? null,
          edited: false,
          variant: r.variant === 'summary' ? 'summary' : 'full',
          summary: savedSummary
            ? {
                text: typeof rs.text === 'string' ? rs.text.replace(/\r\n?/g, '\n').trim() : savedSummary.text,
                stale: savedSummary.stale
              }
            : null
        }
      : null
  if (resume) resume.edited = Boolean(saved.resume?.edited) || resume.text !== (saved.resume?.text.trim() ?? '')
  if (forRun && !resume) throw appError('needResume')
  // Plan 9.1: choosing the summary does not lift the requirement of a filled-in full resume (plan 7.11).
  if (forRun && resume && !resume.text) throw appError('resumeEmpty')
  if (resume && resume.text.length > RESUME_MAX_CHARS) throw appError('resumeTooLong', String(RESUME_MAX_CHARS))
  if (forRun && resume?.variant === 'summary' && !resume.summary?.text) throw appError('summaryEmpty')
  if (resume?.summary && resume.summary.text.length > RESUME_SUMMARY_MAX_CHARS)
    throw appError('summaryTooLong', String(RESUME_SUMMARY_MAX_CHARS))

  const currency = CURRENCIES.find((c) => c === v.currency)
  if (!currency) throw appError('unknownCurrency')
  const minSalary =
    typeof v.minSalary === 'number' && Number.isFinite(v.minSalary) && v.minSalary > 0 ? v.minSalary : null
  const countries = normalizeGeography(v.countries)
  const wishes = typeof v.wishes === 'string' ? v.wishes.slice(0, WISHES_MAX_CHARS) : ''
  if (forRun && countries.length === 0) throw appError('needCountry')

  const a = obj(v.areas)
  const areas = {
    use: bool(a.use),
    items: arr(a.items)
      .slice(0, 100)
      .map((raw, n): LaunchArea => {
        const x = obj(raw)
        const origin = x.origin === 'custom' || x.origin === 'generated' ? x.origin : 'run'
        return {
          key: origin === 'run' ? `r:${n}` : str(x.key, 40),
          name: str(x.name, MAX_AREA_NAME_LENGTH),
          description: str(x.description, MAX_AREA_DESCRIPTION_LENGTH),
          examples: strings(x.examples, MAX_AREA_EXAMPLE_LENGTH, MAX_AREA_EXAMPLES),
          origin,
          enabled: bool(x.enabled),
          saved:
            origin === 'run'
              ? null
              : savedOf(x.saved, (s) => ({
                  name: str(s.name, MAX_AREA_NAME_LENGTH),
                  description: str(s.description, MAX_AREA_DESCRIPTION_LENGTH),
                  examples: strings(s.examples, MAX_AREA_EXAMPLE_LENGTH, MAX_AREA_EXAMPLES),
                  enabled: bool(s.enabled)
                }))
        }
      })
      .filter((x) => x.name)
  }

  const d = obj(v.direction)
  const mode: LaunchDirectionMode = d.mode === 'choose' || d.mode === 'custom' || d.mode === 'free' ? d.mode : 'auto'
  const options = arr(d.options).slice(0, MAX_DIRECTION_OPTIONS).map(optionFrom)
  const picked = [
    ...new Set(
      arr(d.picked).filter(
        (i): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < options.length
      )
    )
  ].sort((x, y) => x - y)
  const dir = {
    mode,
    text: str(d.text, MAX_DIRECTION_TEXT),
    options,
    picked,
    optionsFor: typeof d.optionsFor === 'string' ? d.optionsFor : null
  }
  if (forRun && mode === 'custom' && !dir.text) throw appError('directionEmpty')
  if (forRun && mode === 'choose' && picked.length === 0) throw appError('directionNotPicked')

  const seen = obj(v.seenJobs)
  const history = obj(v.history)
  return {
    maxJobs: maxJobsOk ? (maxJobs as number) : DEFAULT_MAX_JOBS,
    resume,
    countries,
    minSalary,
    currency,
    wishes,
    criteria: normalizeCriteria(v.criteria),
    companies: companiesFrom(v.companies),
    companyPreferences: preferenceBlockFrom(v.companyPreferences),
    jobPreferences: preferenceBlockFrom(v.jobPreferences),
    areas,
    // Stored roles and history are read-only facts: only whether to send them is the user's choice.
    seenJobs: { include: bool(seen.include), items: saved.seenJobs.items },
    history: { include: bool(history.include), items: saved.history.items },
    direction: dir,
    provider: AI_PROVIDERS.find((p) => p === v.provider) ?? saved.provider,
    model: str(v.model, 100) || null,
    effort: str(v.effort, 40) || null,
    language: v.language === 'ru' ? 'ru' : 'en'
  }
}

// ---- from the snapshot to the prompt and the local checks ----

/**
 * The prompt input, built only from the snapshot. Stage 6: the prompt lists only the latest stored roles
 * (MAX_PROMPT_SEEN_JOBS) and says how many are left out; the app's own duplicate check always sees them all.
 */
export function launchRequest(params: LaunchParams, now: string, timezone: string, maxBatches = 1): SearchRequest {
  const seen = params.seenJobs.include ? params.seenJobs.items : []
  const companies: CompanyListEntry[] = params.companies.map((c) => {
    // Left out of this run: a saved ban keeps its status, any other company is sent as "excluded". A saved ban
    // the user unticked is sent as "known": not a ban in this run.
    const status = c.excluded
      ? isBlacklisted(c.status)
        ? c.status
        : 'excluded'
      : isBlacklisted(c.status)
        ? 'known'
        : c.status
    return c.ambiguousName ? { name: c.name, status, ambiguousName: true } : { name: c.name, status }
  })
  const signals = (block: LaunchPreferenceBlock) =>
    usedPreferences(block).map((p) => ({
      origin: p.origin === 'generated' && p.saved && p.text === p.saved.text ? ('model' as const) : ('user' as const),
      text: p.text,
      direction: p.direction,
      tentative: p.origin === 'generated' && p.tentative
    }))
  return {
    // Plan 9.1: only the chosen text is sent; the full text never goes along with a chosen summary.
    resume: params.resume
      ? {
          fileName: params.resume.fileName,
          edited: params.resume.edited,
          text: sentResumeText(params.resume),
          kind: params.resume.variant
        }
      : null,
    preferences: {
      countries: params.countries,
      minSalary: params.minSalary,
      currency: params.currency,
      wishes: params.wishes
    },
    criteria: params.criteria,
    companies,
    seenJobs: seen.slice(-MAX_PROMPT_SEEN_JOBS),
    seenJobsOmitted: Math.max(0, seen.length - MAX_PROMPT_SEEN_JOBS),
    signals: { company: signals(params.companyPreferences), job: signals(params.jobPreferences) },
    areas: usedAreas(params).map((a) => ({ name: a.name, description: a.description, examples: a.examples })),
    direction: { mode: params.direction.mode, text: directionText(params.direction) },
    history: params.history.include ? params.history.items : [],
    params: {
      now,
      timezone,
      maxJobs: params.maxJobs,
      maxRejected: 15,
      language: params.language,
      maxBatches
    }
  }
}

/** Blacklisted company keys of this run, for the app's own check after the answer. */
export function runBlacklistKeys(params: LaunchParams): Map<string, LaunchCompany> {
  return new Map(runBlacklist(params).map((c) => [companyKey(c.name), c]))
}

// ---- "Save to my settings" (plan 5.3) ----

/** What a block save did: how many entries were written, and what cannot be saved from the dialog. */
export interface BlockSaveResult {
  saved: number
  /** Generated texts the user changed for the run: model output is never rewritten, so they stay run-only. */
  notSaved: string[]
}

/**
 * Writes one block of the draft to the permanent settings, through the same AppDb methods as the rest of the app
 * (so revisions and "outdated" marks follow the usual rules). History, evidence, ratings and company statuses are
 * never written from here: the blacklist and stored roles have no save action.
 */
export function saveLaunchBlock(
  db: AppDb,
  block: SavableBlock,
  params: LaunchParams,
  now = new Date()
): BlockSaveResult {
  const result: BlockSaveResult = { saved: 0, notSaved: [] }
  if (block === 'resume') {
    // Only an edited text is saved. Plan 9.1: an edited summary too; the choice of the variant is never saved.
    if (params.resume && params.resume.text !== db.getResume()?.text) {
      db.saveResumeText(params.resume.text, now)
      result.saved++
    }
    const summary = params.resume?.summary
    if (summary && summary.text && summary.text !== db.getProfile().resumeSummary?.text) {
      db.saveProfile({ resumeSummary: summary.text }, now)
      result.saved++
    }
  } else if (block === 'wishes') {
    db.savePreferences({
      countries: params.countries,
      minSalary: params.minSalary,
      currency: params.currency,
      wishes: params.wishes
    })
    result.saved = 1
  } else if (block === 'rules') {
    db.saveCriteria(params.criteria)
    result.saved = 1
  } else if (block === 'companyPreferences' || block === 'jobPreferences') {
    const kind: ProfileKind = block === 'companyPreferences' ? 'company' : 'job'
    for (const p of params[block].items) {
      const [type, a, b] = p.key.split(':')
      if (p.origin === 'run') {
        if (!p.text.trim()) continue
        db.addCustomPreference(kind, p.text, p.direction, now)
        result.saved++
      } else if (p.origin === 'custom' && type === 'c' && p.saved) {
        const id = Number(a)
        if (p.text !== p.saved.text || p.direction !== p.saved.direction) {
          db.updateCustomPreference(id, p.text, p.direction, now)
          result.saved++
        }
        if (p.enabled !== p.saved.enabled) {
          db.setCustomPreferenceEnabled(id, p.enabled, now)
          result.saved++
        }
      } else if (p.origin === 'generated' && type === 'g' && p.saved) {
        if (p.enabled !== p.saved.enabled) {
          db.setPreferenceEnabled(Number(a), Number(b), p.enabled)
          result.saved++
        }
        if (p.text !== p.saved.text || p.direction !== p.saved.direction) result.notSaved.push(p.title)
      }
    }
  } else if (block === 'areas') {
    for (const area of params.areas.items) {
      const input = { name: area.name, description: area.description, examples: area.examples }
      if (area.origin === 'run') {
        const added = db.addInterestArea(input, null, now)
        if (!area.enabled) db.setInterestAreaActive(added.id, false, now)
        result.saved++
      } else if (area.saved) {
        const id = Number(area.key.split(':')[1])
        const s = area.saved
        if (
          area.name !== s.name ||
          area.description !== s.description ||
          JSON.stringify(area.examples) !== JSON.stringify(s.examples)
        ) {
          db.updateInterestArea(id, input, now)
          result.saved++
        }
        if (area.enabled !== s.enabled) {
          db.setInterestAreaActive(id, area.enabled, now)
          result.saved++
        }
      }
    }
  }
  return result
}
