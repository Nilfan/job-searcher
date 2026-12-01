import { DatabaseSync } from 'node:sqlite'
import {
  CURRENCIES,
  type CompanyListEntry,
  type Preferences,
  type Resume,
  type SeenJob
} from '../shared/search/request'
import { JobFinding, RejectedCandidate } from '../shared/search/result'
import { appError } from '../shared/errors'
import type {
  DroppedJob,
  JobDateField,
  JobRow,
  JobStatus,
  ProfileData,
  RunJob,
  RunStatus,
  RunSummary,
  RunTrigger,
  Schedule,
  ScheduleInput,
  ScheduleResult
} from '../shared/types'
import { JOB_STATUSES } from '../shared/types'
import { DEFAULT_COMPANIES, DEFAULT_PREFERENCES } from './search/defaults'

/** Version 1: the first schema. Kept verbatim so old databases and new ones migrate the same way. */
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  resume_file_name TEXT,
  resume_text TEXT,
  resume_uploaded_at TEXT,
  countries_json TEXT NOT NULL,
  min_salary REAL,
  currency TEXT NOT NULL,
  wishes TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('rejected', 'excluded', 'known', 'needs_clarification')),
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS search_runs (
  id INTEGER PRIMARY KEY,
  status TEXT NOT NULL,
  adapter TEXT NOT NULL,
  model TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  notes TEXT,
  queries_json TEXT NOT NULL DEFAULT '[]',
  rejected_json TEXT NOT NULL DEFAULT '[]',
  raw_output TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL UNIQUE,
  ats_provider TEXT,
  ats_job_id TEXT,
  tech_stack_json TEXT NOT NULL,
  finding_json TEXT NOT NULL,
  user_status TEXT CHECK (user_status IN ('applied', 'rejected', 'interview')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_ats ON jobs (ats_provider, ats_job_id) WHERE ats_job_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS run_jobs (
  run_id INTEGER NOT NULL REFERENCES search_runs (id),
  job_id INTEGER NOT NULL REFERENCES jobs (id),
  change TEXT NOT NULL CHECK (change IN ('new', 'seen')),
  PRIMARY KEY (run_id, job_id)
);
`

/**
 * Version 2: "not_suitable" status, applied/rejected dates.
 * SQLite cannot change a CHECK constraint in place, so the jobs table is rebuilt (data kept).
 */
const SCHEMA_V2 = `
CREATE TABLE jobs_v2 (
  id INTEGER PRIMARY KEY,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL UNIQUE,
  ats_provider TEXT,
  ats_job_id TEXT,
  tech_stack_json TEXT NOT NULL,
  finding_json TEXT NOT NULL,
  user_status TEXT CHECK (user_status IN ('applied', 'interview', 'rejected', 'not_suitable')),
  applied_at TEXT,
  rejected_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
INSERT INTO jobs_v2 (id, company, title, url, normalized_url, ats_provider, ats_job_id, tech_stack_json, finding_json,
                     user_status, is_demo, first_seen_at, last_seen_at)
  SELECT id, company, title, url, normalized_url, ats_provider, ats_job_id, tech_stack_json, finding_json,
         user_status, is_demo, first_seen_at, last_seen_at FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_v2 RENAME TO jobs;
CREATE UNIQUE INDEX jobs_ats ON jobs (ats_provider, ats_job_id) WHERE ats_job_id IS NOT NULL;
`

/** Version 3: scheduled searches; runs remember what started them. */
const SCHEMA_V3 = `
ALTER TABLE search_runs ADD COLUMN trigger TEXT NOT NULL DEFAULT 'manual';
CREATE TABLE schedules (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dates', 'weekly', 'biweekly')),
  dates_json TEXT NOT NULL DEFAULT '[]',
  weekdays_json TEXT NOT NULL DEFAULT '[]',
  time TEXT NOT NULL,
  anchor_date TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_handled_at TEXT NOT NULL,
  last_result TEXT,
  last_result_at TEXT,
  last_run_id INTEGER
);
`

/** Version 4: dropped jobs kept across runs; schedules may ignore the 2-hour rule; jobs added by hand. */
const SCHEMA_V4 = `
CREATE TABLE dropped_jobs (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL,
  title TEXT,
  url TEXT,
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  locations_json TEXT NOT NULL DEFAULT '[]',
  tech_stack_json TEXT NOT NULL DEFAULT '[]',
  finding_json TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  times_seen INTEGER NOT NULL DEFAULT 1,
  last_run_id INTEGER,
  restored_job_id INTEGER,
  restored_at TEXT
);
ALTER TABLE schedules ADD COLUMN run_if_recent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN added_manually INTEGER NOT NULL DEFAULT 0;
`

/** Version 5: each run keeps the exact prompt it sent. */
const SCHEMA_V5 = `ALTER TABLE search_runs ADD COLUMN prompt TEXT;`

/** Version 6: the resume text can be edited by hand. */
const SCHEMA_V6 = `ALTER TABLE profile ADD COLUMN resume_edited_at TEXT;`

/** Longest resume text kept (also the limit for extracted text). */
export const RESUME_MAX_CHARS = 60_000

type Migration = string | ((db: AppDb) => void)

const MIGRATIONS: Migration[] = [
  SCHEMA_V1,
  SCHEMA_V2,
  SCHEMA_V3,
  (app) => {
    app.db.exec(SCHEMA_V4)
    // Move candidates dropped by earlier runs into the new table.
    for (const r of app.db
      .prepare(`SELECT id, started_at, rejected_json FROM search_runs ORDER BY id`)
      .all() as Row[]) {
      app.recordDropped(
        Number(r.id),
        json<unknown[]>(r.rejected_json, []).flatMap(readRejected),
        new Date(String(r.started_at))
      )
    }
  },
  SCHEMA_V5,
  SCHEMA_V6
]

/** Reads a stored rejected candidate; older runs lack summary/locations/techStack. */
function readRejected(x: unknown): RejectedCandidate[] {
  const parsed = RejectedCandidate.safeParse({ summary: '', locations: [], techStack: [], ...(x as object) })
  return parsed.success ? [parsed.data] : []
}

/** One dropped job = one row: by link, or by company + title when there is no link. */
export function droppedKey(c: { company: string; title: string | null; url: string | null }): string {
  return c.url ? normalizeUrl(c.url) : `nourl:${normalizeCompany(c.company)}|${(c.title ?? '').trim().toLowerCase()}`
}
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Local calendar day, YYYY-MM-DD. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const TRACKING_PARAMS = /^(utm_.*|gh_src|gh_jid_src|source|src|ref|referrer|lever-source.*|ashby_.*|trk|fbclid|gclid)$/i

/** Lower-case host, no tracking parameters, no hash, no trailing slash. */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim())
    u.hash = ''
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key)
    u.searchParams.sort()
    const path = u.pathname.replace(/\/+$/, '')
    return `${u.protocol}//${u.host}${path}${u.search}`
  } catch {
    return raw.trim().toLowerCase()
  }
}

export function normalizeCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(gmbh|inc|ltd|llc|ag|se|bv|sa)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

type Row = Record<string, unknown>
const json = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === 'string' ? (JSON.parse(value) as T) : fallback
  } catch {
    return fallback
  }
}

/** All SQL lives here, with bound parameters only. Model output is never turned into SQL. */
export class AppDb {
  readonly db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
    this.db.exec('PRAGMA foreign_keys = ON')
    this.seed()
  }

  close(): void {
    this.db.close()
  }

  /** Applies pending migrations in one transaction each; foreign keys are off while tables are rebuilt. */
  private migrate(): void {
    const current = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version)
    if (current >= MIGRATIONS.length) return
    this.db.exec('PRAGMA foreign_keys = OFF')
    for (let version = current; version < MIGRATIONS.length; version++) {
      this.db.exec('BEGIN')
      try {
        const migration = MIGRATIONS.at(version)!
        if (typeof migration === 'string') this.db.exec(migration)
        else migration(this)
        this.db.exec(`PRAGMA user_version = ${version + 1}`)
        this.db.exec('COMMIT')
      } catch (e) {
        this.db.exec('ROLLBACK')
        throw e
      }
    }
    const broken = this.db.prepare('PRAGMA foreign_key_check').all()
    if (broken.length) throw new Error(`Database migration left ${broken.length} broken references`)
  }

  get schemaVersion(): number {
    return Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version)
  }

  private seed(): void {
    const now = new Date().toISOString()
    const p = DEFAULT_PREFERENCES
    this.db
      .prepare(
        `INSERT OR IGNORE INTO profile (id, countries_json, min_salary, currency, wishes, updated_at) VALUES (1, ?, ?, ?, ?, ?)`
      )
      .run(JSON.stringify(p.countries), p.minSalary, p.currency, p.wishes, now)
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO companies (name, normalized_name, status, reason) VALUES (?, ?, ?, ?)`
    )
    for (const c of DEFAULT_COMPANIES) insert.run(c.name, normalizeCompany(c.name), c.status, c.reason)
  }

  // ---- profile ----

  getProfile(): ProfileData {
    const r = this.db.prepare(`SELECT * FROM profile WHERE id = 1`).get() as Row
    const text = typeof r.resume_text === 'string' ? r.resume_text : null
    return {
      resume: text
        ? {
            fileName: typeof r.resume_file_name === 'string' ? r.resume_file_name : null,
            uploadedAt: typeof r.resume_uploaded_at === 'string' ? r.resume_uploaded_at : null,
            editedAt: typeof r.resume_edited_at === 'string' ? r.resume_edited_at : null,
            text
          }
        : null,
      preferences: {
        countries: json<string[]>(r.countries_json, []),
        minSalary: typeof r.min_salary === 'number' ? r.min_salary : null,
        currency: CURRENCIES.find((c) => c === r.currency) ?? 'EUR',
        wishes: String(r.wishes ?? '')
      }
    }
  }

  getResume(): Resume | null {
    const r = this.db
      .prepare(`SELECT resume_file_name, resume_text, resume_edited_at FROM profile WHERE id = 1`)
      .get() as Row
    return typeof r.resume_text === 'string' && r.resume_text
      ? {
          fileName: typeof r.resume_file_name === 'string' ? r.resume_file_name : null,
          edited: typeof r.resume_edited_at === 'string',
          text: r.resume_text
        }
      : null
  }

  /** Text extracted from an uploaded file; replaces any earlier (also edited) text. */
  setResume(fileName: string, text: string): void {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `UPDATE profile SET resume_file_name = ?, resume_text = ?, resume_uploaded_at = ?, resume_edited_at = NULL, updated_at = ? WHERE id = 1`
      )
      .run(fileName, text, now, now)
  }

  /** The user's own version of the text; keeps the file name it came from, if any. */
  saveResumeText(text: string, now = new Date()): void {
    const clean = String(text ?? '')
      .replace(/\r\n?/g, '\n')
      .trim()
    if (!clean) throw appError('resumeEmpty')
    if (clean.length > RESUME_MAX_CHARS) throw appError('resumeTooLong', String(RESUME_MAX_CHARS))
    const t = now.toISOString()
    this.db
      .prepare(`UPDATE profile SET resume_text = ?, resume_edited_at = ?, updated_at = ? WHERE id = 1`)
      .run(clean, t, t)
  }

  clearResume(): void {
    this.db
      .prepare(
        `UPDATE profile SET resume_file_name = NULL, resume_text = NULL, resume_uploaded_at = NULL, resume_edited_at = NULL, updated_at = ? WHERE id = 1`
      )
      .run(new Date().toISOString())
  }

  savePreferences(p: Preferences): void {
    const countries = [...new Set(p.countries.map((c) => c.trim()).filter(Boolean))]
    const minSalary =
      typeof p.minSalary === 'number' && Number.isFinite(p.minSalary) && p.minSalary > 0 ? p.minSalary : null
    if (!CURRENCIES.includes(p.currency)) throw appError('unknownCurrency')
    this.db
      .prepare(
        `UPDATE profile SET countries_json = ?, min_salary = ?, currency = ?, wishes = ?, updated_at = ? WHERE id = 1`
      )
      .run(
        JSON.stringify(countries),
        minSalary,
        p.currency,
        String(p.wishes ?? '').slice(0, 20_000),
        new Date().toISOString()
      )
  }

  // ---- companies ----

  listCompanies(): CompanyListEntry[] {
    return (this.db.prepare(`SELECT name, status, reason FROM companies ORDER BY name`).all() as Row[]).map((r) => ({
      name: String(r.name),
      status: r.status as CompanyListEntry['status'],
      reason: String(r.reason)
    }))
  }

  /** Status of a company by normalized name, if it is on the list. */
  companyStatus(name: string): CompanyListEntry['status'] | null {
    const r = this.db.prepare(`SELECT status FROM companies WHERE normalized_name = ?`).get(normalizeCompany(name)) as
      Row | undefined
    return r ? (r.status as CompanyListEntry['status']) : null
  }

  // ---- runs ----

  startRun(
    adapter: 'codex' | 'fake',
    model: string | null,
    trigger: RunTrigger = 'manual',
    now = new Date(),
    prompt: string | null = null
  ): number {
    const r = this.db
      .prepare(
        `INSERT INTO search_runs (status, adapter, model, trigger, started_at, prompt) VALUES ('running', ?, ?, ?, ?, ?)`
      )
      .run(adapter, model, trigger, now.toISOString(), prompt)
    return Number(r.lastInsertRowid)
  }

  finishRun(
    id: number,
    result: {
      status: Exclude<RunStatus, 'running'>
      error?: string | null
      notes?: string | null
      queries?: string[]
      rejected?: RejectedCandidate[]
      rawOutput?: string | null
    },
    now = new Date()
  ): void {
    this.db
      .prepare(
        `UPDATE search_runs SET status = ?, finished_at = ?, error = ?, notes = ?, queries_json = ?, rejected_json = ?, raw_output = ? WHERE id = ?`
      )
      .run(
        result.status,
        now.toISOString(),
        result.error ?? null,
        result.notes ?? null,
        JSON.stringify(result.queries ?? []),
        JSON.stringify(result.rejected ?? []),
        result.rawOutput ?? null,
        id
      )
  }

  /** Runs left "running" by a crash or a closed app. */
  markInterruptedRuns(): number {
    const r = this.db
      .prepare(`UPDATE search_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'`)
      .run(new Date().toISOString())
    return Number(r.changes)
  }

  getRun(id: number): RunSummary | null {
    const r = this.db.prepare(`SELECT * FROM search_runs WHERE id = ?`).get(id) as Row | undefined
    if (!r) return null
    const jobs = (
      this.db
        .prepare(
          `SELECT j.*, rj.change FROM run_jobs rj JOIN jobs j ON j.id = rj.job_id WHERE rj.run_id = ? ORDER BY j.id`
        )
        .all(id) as Row[]
    ).map((row): RunJob => ({ ...toJobRow(row), change: row.change === 'seen' ? 'seen' : 'new' }))
    return {
      id: Number(r.id),
      status: r.status as RunStatus,
      trigger: r.trigger === 'schedule' ? 'schedule' : 'manual',
      adapter: r.adapter === 'fake' ? 'fake' : 'codex',
      model: typeof r.model === 'string' ? r.model : null,
      startedAt: String(r.started_at),
      finishedAt: typeof r.finished_at === 'string' ? r.finished_at : null,
      error: typeof r.error === 'string' ? r.error : null,
      notes: typeof r.notes === 'string' ? r.notes : null,
      queries: json<string[]>(r.queries_json, []),
      prompt: typeof r.prompt === 'string' ? r.prompt : null,
      jobs,
      rejected: json<unknown[]>(r.rejected_json, []).flatMap(readRejected)
    }
  }

  lastRun(): RunSummary | null {
    const r = this.db.prepare(`SELECT id FROM search_runs ORDER BY id DESC LIMIT 1`).get() as Row | undefined
    return r ? this.getRun(Number(r.id)) : null
  }

  /** Id of the most recent run, or null; lets a previewed prompt detect that another run happened since. */
  lastRunId(): number | null {
    const r = this.db.prepare(`SELECT MAX(id) AS id FROM search_runs`).get() as Row
    return typeof r.id === 'number' ? r.id : null
  }

  /** Start time of the most recent search of any outcome, for the scheduler's 2-hour rule. */
  lastRunStartedAt(): Date | null {
    const r = this.db.prepare(`SELECT started_at FROM search_runs ORDER BY started_at DESC LIMIT 1`).get() as
      Row | undefined
    return r && typeof r.started_at === 'string' ? new Date(r.started_at) : null
  }

  // ---- dropped jobs ----

  /**
   * Keeps candidates a run dropped. "already_seen" is skipped: it is a duplicate, not an unsuitable job.
   * The same job dropped again updates its row (reason, dates, counter). `findings` holds full data
   * for jobs the app itself dropped (company on the list), keyed by droppedKey.
   */
  recordDropped(
    runId: number,
    candidates: RejectedCandidate[],
    now = new Date(),
    findings = new Map<string, JobFinding>()
  ): void {
    const t = now.toISOString()
    const upsert = this.db.prepare(
      `INSERT INTO dropped_jobs (key, company, title, url, reason, details, summary, locations_json, tech_stack_json, finding_json, first_seen_at, last_seen_at, last_run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET
         company = excluded.company, title = excluded.title, url = excluded.url, reason = excluded.reason,
         details = excluded.details, summary = excluded.summary, locations_json = excluded.locations_json,
         tech_stack_json = excluded.tech_stack_json, finding_json = COALESCE(excluded.finding_json, finding_json),
         last_seen_at = excluded.last_seen_at, last_run_id = excluded.last_run_id, times_seen = times_seen + 1`
    )
    for (const c of candidates) {
      if (c.reason === 'already_seen') continue
      const key = droppedKey(c)
      const finding = findings.get(key)
      upsert.run(
        key,
        c.company,
        c.title,
        c.url,
        c.reason,
        c.details,
        c.summary,
        JSON.stringify(c.locations),
        JSON.stringify(c.techStack),
        finding ? JSON.stringify(finding) : null,
        t,
        t,
        runId
      )
    }
  }

  listDropped(): DroppedJob[] {
    return (this.db.prepare(`SELECT * FROM dropped_jobs ORDER BY last_seen_at DESC, id DESC`).all() as Row[]).map(
      (r) => ({
        id: Number(r.id),
        company: String(r.company),
        title: typeof r.title === 'string' ? r.title : null,
        url: typeof r.url === 'string' ? r.url : null,
        reason: r.reason as DroppedJob['reason'],
        details: String(r.details),
        summary: String(r.summary ?? ''),
        locations: json<string[]>(r.locations_json, []),
        techStack: json<string[]>(r.tech_stack_json, []),
        firstSeenAt: String(r.first_seen_at),
        lastSeenAt: String(r.last_seen_at),
        timesSeen: Number(r.times_seen),
        restoredJobId: typeof r.restored_job_id === 'number' ? r.restored_job_id : null,
        restoredAt: typeof r.restored_at === 'string' ? r.restored_at : null
      })
    )
  }

  /** The full finding stored with a dropped job (only when the app itself dropped a complete job). */
  droppedFinding(id: number): JobFinding | null {
    const r = this.db.prepare(`SELECT finding_json FROM dropped_jobs WHERE id = ?`).get(id) as Row | undefined
    if (!r) throw appError('notFound')
    const parsed = typeof r.finding_json === 'string' ? JobFinding.safeParse(JSON.parse(r.finding_json)) : null
    return parsed?.success ? parsed.data : null
  }

  markDroppedRestored(id: number, jobId: number, now = new Date()): void {
    this.db
      .prepare(`UPDATE dropped_jobs SET restored_job_id = ?, restored_at = ? WHERE id = ?`)
      .run(jobId, now.toISOString(), id)
  }

  // ---- schedules ----

  /** Raw schedules without the computed next run (see ScheduleService). */
  listSchedules(): (Omit<Schedule, 'nextRunAt'> & { lastHandledAt: string })[] {
    return (this.db.prepare(`SELECT * FROM schedules ORDER BY id`).all() as Row[]).map((r) => ({
      id: Number(r.id),
      kind: r.kind as Schedule['kind'],
      dates: json<string[]>(r.dates_json, []),
      weekdays: json<number[]>(r.weekdays_json, []),
      time: String(r.time),
      anchorDate: typeof r.anchor_date === 'string' ? r.anchor_date : null,
      runIfRecent: r.run_if_recent === 1,
      enabled: r.enabled === 1,
      createdAt: String(r.created_at),
      lastHandledAt: String(r.last_handled_at),
      lastResult: typeof r.last_result === 'string' ? (r.last_result as ScheduleResult) : null,
      lastResultAt: typeof r.last_result_at === 'string' ? r.last_result_at : null,
      lastRunId: typeof r.last_run_id === 'number' ? r.last_run_id : null
    }))
  }

  /** `input` must be validated. last_handled_at = now, so past launch times never fire right after creation. */
  createSchedule(input: ScheduleInput, now = new Date()): number {
    const t = now.toISOString()
    const r = this.db
      .prepare(
        `INSERT INTO schedules (kind, dates_json, weekdays_json, time, anchor_date, enabled, run_if_recent, created_at, updated_at, last_handled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.kind,
        JSON.stringify(input.dates),
        JSON.stringify(input.weekdays),
        input.time,
        input.anchorDate,
        input.enabled ? 1 : 0,
        input.runIfRecent ? 1 : 0,
        t,
        t,
        t
      )
    return Number(r.lastInsertRowid)
  }

  /** Editing also resets last_handled_at, so the new rule starts from now. */
  updateSchedule(id: number, input: ScheduleInput, now = new Date()): void {
    const t = now.toISOString()
    const r = this.db
      .prepare(
        `UPDATE schedules SET kind = ?, dates_json = ?, weekdays_json = ?, time = ?, anchor_date = ?, enabled = ?, run_if_recent = ?,
           updated_at = ?, last_handled_at = ? WHERE id = ?`
      )
      .run(
        input.kind,
        JSON.stringify(input.dates),
        JSON.stringify(input.weekdays),
        input.time,
        input.anchorDate,
        input.enabled ? 1 : 0,
        input.runIfRecent ? 1 : 0,
        t,
        t,
        id
      )
    if (Number(r.changes) === 0) throw appError('notFound')
  }

  deleteSchedule(id: number): void {
    this.db.prepare(`DELETE FROM schedules WHERE id = ?`).run(id)
  }

  markScheduleHandled(
    id: number,
    occurrence: Date,
    result: ScheduleResult,
    runId: number | null,
    now = new Date()
  ): void {
    this.db
      .prepare(
        `UPDATE schedules SET last_handled_at = ?, last_result = ?, last_result_at = ?, last_run_id = COALESCE(?, last_run_id) WHERE id = ?`
      )
      .run(occurrence.toISOString(), result, now.toISOString(), runId, id)
  }

  // ---- jobs ----

  /**
   * Stores a validated finding. Same ATS ID or same normalized URL = the same job (updated, user status kept).
   */
  upsertJob(
    runId: number | null,
    finding: JobFinding,
    isDemo: boolean,
    addedManually = false
  ): { jobId: number; change: 'new' | 'seen' } {
    const now = new Date().toISOString()
    const normalized = normalizeUrl(finding.url)
    const existing = (
      finding.atsJobId
        ? this.db
            .prepare(`SELECT id FROM jobs WHERE (ats_provider = ? AND ats_job_id = ?) OR normalized_url = ?`)
            .get(finding.atsProvider, finding.atsJobId, normalized)
        : this.db.prepare(`SELECT id FROM jobs WHERE normalized_url = ?`).get(normalized)
    ) as Row | undefined

    let jobId: number
    let change: 'new' | 'seen'
    if (existing) {
      jobId = Number(existing.id)
      change = 'seen'
      this.db
        .prepare(
          // A job found again by a search is verified again, so it is no longer "added manually".
          `UPDATE jobs SET company = ?, title = ?, url = ?, tech_stack_json = ?, finding_json = ?, last_seen_at = ?,
             added_manually = CASE WHEN ? THEN added_manually ELSE 0 END WHERE id = ?`
        )
        .run(
          finding.company,
          finding.title,
          finding.url,
          JSON.stringify(finding.techStack),
          JSON.stringify(finding),
          now,
          addedManually ? 1 : 0,
          jobId
        )
    } else {
      change = 'new'
      const r = this.db
        .prepare(
          `INSERT INTO jobs (company, title, url, normalized_url, ats_provider, ats_job_id, tech_stack_json, finding_json, is_demo, added_manually, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          finding.company,
          finding.title,
          finding.url,
          normalized,
          finding.atsProvider,
          finding.atsJobId,
          JSON.stringify(finding.techStack),
          JSON.stringify(finding),
          isDemo ? 1 : 0,
          addedManually ? 1 : 0,
          now,
          now
        )
      jobId = Number(r.lastInsertRowid)
    }
    if (runId !== null)
      this.db
        .prepare(`INSERT OR REPLACE INTO run_jobs (run_id, job_id, change) VALUES (?, ?, ?)`)
        .run(runId, jobId, change)
    return { jobId, change }
  }

  listJobs(): JobRow[] {
    return (this.db.prepare(`SELECT * FROM jobs ORDER BY last_seen_at DESC, id DESC`).all() as Row[]).map(toJobRow)
  }

  seenJobs(): SeenJob[] {
    return (this.db.prepare(`SELECT company, title, url, ats_job_id FROM jobs ORDER BY id`).all() as Row[]).map(
      (r) => ({
        company: String(r.company),
        title: String(r.title),
        url: String(r.url),
        atsJobId: typeof r.ats_job_id === 'string' ? r.ats_job_id : null
      })
    )
  }

  /**
   * Sets the user's status. "applied" fills applied_at and "rejected" fills rejected_at with today,
   * only if empty: an earlier date (or one the user typed) is never overwritten. Dates stay when the status changes.
   */
  setJobStatus(id: number, status: JobStatus | null, day = today()): void {
    if (status !== null && !JOB_STATUSES.includes(status)) throw appError('unknownStatus')
    this.db
      .prepare(
        `UPDATE jobs SET user_status = ?,
           applied_at = CASE WHEN ? = 'applied' THEN COALESCE(applied_at, ?) ELSE applied_at END,
           rejected_at = CASE WHEN ? = 'rejected' THEN COALESCE(rejected_at, ?) ELSE rejected_at END
         WHERE id = ?`
      )
      .run(status, status, day, status, day, id)
  }

  /** Manual edit of a date; null clears it. */
  setJobDate(id: number, field: JobDateField, date: string | null): void {
    if (date !== null && (!DATE.test(date) || Number.isNaN(Date.parse(date)))) throw appError('badDate')
    const column = field === 'appliedAt' ? 'applied_at' : field === 'rejectedAt' ? 'rejected_at' : null
    if (!column) throw appError('badDate')
    this.db.prepare(`UPDATE jobs SET ${column} = ? WHERE id = ?`).run(date, id)
  }
}

function toJobRow(r: Row): JobRow {
  const finding = JobFinding.parse(JSON.parse(String(r.finding_json)))
  return {
    id: Number(r.id),
    company: String(r.company),
    title: String(r.title),
    url: String(r.url),
    techStack: json<string[]>(r.tech_stack_json, []),
    status: JOB_STATUSES.find((s) => s === r.user_status) ?? null,
    appliedAt: typeof r.applied_at === 'string' ? r.applied_at : null,
    rejectedAt: typeof r.rejected_at === 'string' ? r.rejected_at : null,
    addedManually: r.added_manually === 1,
    isDemo: r.is_demo === 1,
    firstSeenAt: String(r.first_seen_at),
    lastSeenAt: String(r.last_seen_at),
    finding
  }
}
