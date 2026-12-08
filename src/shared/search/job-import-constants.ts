/**
 * Plan 4.8: adding one job by its URL — the parts shared by main and renderer. No zod here: the renderer imports this
 * file. The answer's schema is in `job-import.ts`.
 */
import type { AiProvider } from '../types'
import { DEAD_VALIDITY, type JobValidity } from './feedback'

export const JOB_IMPORT_OUTCOMES = ['job', 'not_a_job', 'unavailable'] as const
export type JobImportOutcome = (typeof JOB_IMPORT_OUTCOMES)[number]

/** Longest accepted URL; a longer input is not a job link. */
export const JOB_URL_MAX = 2000

export type JobUrlProblem = 'empty' | 'notUrl' | 'scheme' | 'tooLong'

/**
 * Plan 4.8: only a full, correct http(s) URL is a job link. Plain text, a search query, a bare domain without a scheme
 * and other schemes are refused before any model call. Used by the page and checked again in main.
 */
export function checkJobUrl(raw: string): { ok: true; url: string } | { ok: false; problem: JobUrlProblem } {
  const text = raw.trim()
  if (!text) return { ok: false, problem: 'empty' }
  if (text.length > JOB_URL_MAX) return { ok: false, problem: 'tooLong' }
  if (/\s/.test(text)) return { ok: false, problem: 'notUrl' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, problem: 'notUrl' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, problem: 'scheme' }
  // A public host has a dot: "https://jobs" or "https://foo" is not a posting link. No credentials in the link.
  if (!url.hostname.includes('.') || url.username || url.password) return { ok: false, problem: 'notUrl' }
  return { ok: true, url: url.toString() }
}

/** Which list of Jobs a stored job belongs to (plan 7.4): closed/non-existent, unsuitable or found. */
export type JobListTab = 'found' | 'unsuitable' | 'closed'

/** The three lists never overlap: a closed or non-existent job is under "Closed" even when marked unsuitable. */
export function jobListTab(job: { validity: JobValidity; status: string | null }): JobListTab {
  if ((DEAD_VALIDITY as readonly string[]).includes(job.validity)) return 'closed'
  return job.status === 'not_suitable' ? 'unsuitable' : 'found'
}

/** Where a job added by URL came from (stored with the job). */
export interface JobImportOrigin {
  /** The link the user gave. */
  sourceUrl: string
  /** The official page of the role the model verified (may equal the source). */
  officialUrl: string
  /** Pages the model reported it opened itself. */
  pagesRead: string[]
  /**
   * Plan 4.8 addendum: the posting text was fetched by the app through the provider's official API (the model could
   * not read the page). The model did not open these addresses; it read the text the app gave it.
   */
  appSource?: JobImportAppSource | null
  provider: AiProvider
  model: string | null
  effort: string | null
  /** When the job was added or last updated by URL. */
  importedAt: string
}

/** Official routes the app can read a posting through when the page cannot be read (plan 4.8 addendum). */
export type JobImportSourceKind = 'ashby_api'

/** Why the official route confirmed no posting. None of these means the role is closed or does not exist. */
export const SOURCE_PROBLEMS = [
  'not_in_board',
  'ambiguous',
  'http_error',
  'rate_limited',
  'timeout',
  'too_large',
  'bad_response',
  'network',
  'no_description'
] as const
export type SourceProblem = (typeof SOURCE_PROBLEMS)[number]

/** Data the app itself fetched for an import: where from and when. */
export interface JobImportAppSource {
  kind: JobImportSourceKind
  /** The API address requested. */
  apiUrl: string
  /** The posting's official URL as the API names it. */
  jobUrl: string
  fetchedAt: string
}

/** Before the dialog runs anything: is the link already stored, and is the profile ready for an assessment. */
export interface JobImportCheck {
  url: string
  /** A stored job with this link (given or official URL); adding again updates it instead of a copy. */
  existing: { id: number; title: string; company: string; tab: JobListTab } | null
  /** What the assessment needs and is missing: a resume text, at least one country. */
  missing: ('resume' | 'countries')[]
  /** Plan 4.8 addendum: the official API the app may read this posting through if the page cannot be read. */
  officialRoute: JobImportSourceKind | null
}

/**
 * A mismatch of an added job, shown in the dialog: a hard rule broken or unclear, no eligible or only unclear
 * countries, a demand for an existing right to work, a company on the blacklist ("detail" = its status) or with a
 * confirmed link to an excluded country, a closed or not confirmed open posting. "detail" is text from the answer.
 */
export const JOB_IMPORT_ISSUES = [
  'rule_violated',
  'rule_unclear',
  'country_none',
  'country_unclear',
  'work_auth',
  'blacklisted',
  'company_country',
  'closed',
  'unconfirmed'
] as const
export interface JobImportIssue {
  kind: (typeof JOB_IMPORT_ISSUES)[number]
  detail: string
}

export type JobImportResult =
  | {
      status: 'added' | 'updated'
      jobId: number
      title: string
      company: string
      /** The list the job is in now. */
      tab: JobListTab
      /** Mismatches the user must see: broken hard rules, no eligible country, a blacklisted company, closed. */
      issues: JobImportIssue[]
      notes: string
      /** The posting text came from the provider's official API, fetched by the app; null = the model read the page. */
      via: JobImportSourceKind | null
    }
  /** Nothing was saved: the page is not one posting, or it could not be read. */
  | {
      status: 'not_a_job' | 'unavailable'
      reason: string
      notes: string
      /** The official API was tried too and confirmed nothing: why. Null = not tried (no supported provider). */
      source: { kind: JobImportSourceKind; problem: SourceProblem; detail: string } | null
    }

/** Plan 4.8 addendum: the import running now, as the notification badge shows it. */
export interface JobImportRunning {
  url: string
  startedAt: string
}
