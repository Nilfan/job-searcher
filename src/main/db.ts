import { DatabaseSync } from 'node:sqlite'
import {
  CURRENCIES,
  type CompanyListEntry,
  type CompanyListStatus,
  COMPANY_LIST_STATUSES,
  type Preferences,
  type Resume,
  type SearchCriteria,
  type SeenJob
} from '../shared/search/request'
import { JobFinding, RejectedCandidate } from '../shared/search/result'
import {
  ASSESSMENT_CONFIRMATION,
  ASSESSMENT_FIT,
  ASSESSMENT_INTEREST,
  COMPANY_ORIGINS,
  COMPANY_RATINGS,
  CONFIDENCE,
  CompanyFacts,
  DIRECTION_MODES,
  EMPTY_COMPANY_FACTS,
  JOB_RATINGS,
  JOB_VALIDITY,
  JobBrief,
  PROFILE_KINDS,
  RESEARCH_STAGES,
  SALARY_COMPONENTS,
  SALARY_KINDS,
  SALARY_PERIODS,
  STEP_STATUSES,
  isCompanyRating,
  isJobRating,
  sqlIn,
  type CompanyOrigin,
  type JobValidity,
  type ProfileKind
} from '../shared/search/records'
import { appError } from '../shared/errors'
import type {
  CompanyRecord,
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
  ScheduleResult,
  SalaryFact
} from '../shared/types'
import { JOB_STATUSES } from '../shared/types'
import { normalizeCriteria } from './search/criteria'
import { briefFromFinding } from './search/brief'
import { DEFAULT_CRITERIA, DEFAULT_PREFERENCES } from './search/defaults'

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

/**
 * Version 7: search rules (hard rules + soft preferences) live in the profile and are edited by the user.
 * Until now the search applied a hidden DEFAULT_CRITERIA; an existing profile gets exactly those rules,
 * so the next search behaves the same, but they are now visible and editable.
 */
const SCHEMA_V7 = `ALTER TABLE profile ADD COLUMN criteria_json TEXT;`

/**
 * Version 8: data of the directed search.
 * - companies become company cards (facts, note, 1–4 rating, origin); `status` is now optional:
 *   NULL = not on the status list. Ids, statuses and reasons are kept.
 * - jobs link to a company by id (the old display name stays in `company`), get user feedback
 *   (1–5 rating, note), validity, and a brief built from the stored finding (no web requests).
 * - salary facts, preference profiles, industries, research series, directions, steps and model assessments.
 * - feedback revisions: bumped by triggers whenever a rating, note or a significant fact of a rated/noted
 *   record changes, so preference profiles can tell they are outdated without calling the model.
 */
const SCHEMA_V8 = `
CREATE TABLE companies_v8 (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  status TEXT CHECK (status IS NULL OR status IN ('rejected', 'excluded', 'known', 'needs_clarification')),
  reason TEXT NOT NULL DEFAULT '',
  website TEXT,
  product TEXT,
  industry TEXT,
  product_type TEXT,
  facts_json TEXT NOT NULL DEFAULT '{"tasks":[],"stack":[],"hiringGeography":[],"sources":[],"unknowns":[]}',
  facts_updated_at TEXT,
  note TEXT,
  rating INTEGER CHECK (rating IS NULL OR rating IN (${sqlIn(COMPANY_RATINGS)})),
  feedback_updated_at TEXT,
  origin TEXT NOT NULL CHECK (origin IN (${sqlIn(COMPANY_ORIGINS)})),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO companies_v8 (id, name, normalized_name, status, reason, origin, created_at, updated_at)
  SELECT id, name, normalized_name, status, reason, 'legacy_list', :now, :now FROM companies;
DROP TABLE companies;
ALTER TABLE companies_v8 RENAME TO companies;
CREATE INDEX companies_status ON companies (status) WHERE status IS NOT NULL;

ALTER TABLE jobs ADD COLUMN company_id INTEGER REFERENCES companies (id);
ALTER TABLE jobs ADD COLUMN rating INTEGER CHECK (rating IS NULL OR rating IN (${sqlIn(JOB_RATINGS)}));
ALTER TABLE jobs ADD COLUMN note TEXT;
ALTER TABLE jobs ADD COLUMN feedback_updated_at TEXT;
ALTER TABLE jobs ADD COLUMN validity TEXT NOT NULL DEFAULT 'unchecked' CHECK (validity IN (${sqlIn(JOB_VALIDITY)}));
ALTER TABLE jobs ADD COLUMN validity_reason TEXT;
ALTER TABLE jobs ADD COLUMN validity_checked_at TEXT;
ALTER TABLE jobs ADD COLUMN brief_json TEXT;
ALTER TABLE jobs ADD COLUMN brief_updated_at TEXT;
CREATE INDEX jobs_company ON jobs (company_id);

CREATE TABLE salary_facts (
  id INTEGER PRIMARY KEY,
  job_id INTEGER REFERENCES jobs (id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (${sqlIn(SALARY_KINDS)})),
  component TEXT NOT NULL CHECK (component IN (${sqlIn(SALARY_COMPONENTS)})),
  min REAL,
  max REAL,
  currency TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN (${sqlIn(SALARY_PERIODS)})),
  country TEXT NOT NULL,
  level TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  quote TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL,
  confidence TEXT CHECK (confidence IS NULL OR confidence IN (${sqlIn(CONFIDENCE)})),
  origin TEXT NOT NULL CHECK (origin IN ('finding', 'research')),
  created_at TEXT NOT NULL,
  CHECK (job_id IS NOT NULL OR company_id IS NOT NULL)
);
CREATE INDEX salary_facts_job ON salary_facts (job_id);
CREATE INDEX salary_facts_company ON salary_facts (company_id);

CREATE TABLE feedback_revisions (
  kind TEXT PRIMARY KEY CHECK (kind IN (${sqlIn(PROFILE_KINDS)})),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO feedback_revisions (kind, revision) VALUES ('company', 0), ('job', 0);

CREATE TABLE preference_profiles (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (${sqlIn(PROFILE_KINDS)})),
  version INTEGER NOT NULL,
  content_json TEXT NOT NULL,
  source_refs_json TEXT NOT NULL DEFAULT '[]',
  snapshot_json TEXT NOT NULL DEFAULT '[]',
  input_revision INTEGER NOT NULL,
  model TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (kind, version)
);

CREATE TABLE industries (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  origin TEXT NOT NULL CHECK (origin IN ('model', 'user')),
  explanation TEXT NOT NULL DEFAULT '',
  examples_json TEXT NOT NULL DEFAULT '[]',
  selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE research_series (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
ALTER TABLE search_runs ADD COLUMN series_id INTEGER REFERENCES research_series (id);

CREATE TABLE search_directions (
  id INTEGER PRIMARY KEY,
  run_id INTEGER REFERENCES search_runs (id),
  series_id INTEGER REFERENCES research_series (id),
  mode TEXT NOT NULL CHECK (mode IN (${sqlIn(DIRECTION_MODES)})),
  use_company_profile INTEGER NOT NULL CHECK (use_company_profile IN (0, 1)),
  company_profile_id INTEGER REFERENCES preference_profiles (id),
  use_job_profile INTEGER NOT NULL CHECK (use_job_profile IN (0, 1)),
  job_profile_id INTEGER REFERENCES preference_profiles (id),
  use_industries INTEGER NOT NULL CHECK (use_industries IN (0, 1)),
  industries_json TEXT NOT NULL DEFAULT '[]',
  custom_text TEXT NOT NULL DEFAULT '',
  brief_json TEXT,
  plan_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX search_directions_run ON search_directions (run_id);
CREATE INDEX search_directions_series ON search_directions (series_id);

CREATE TABLE research_steps (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES search_runs (id),
  series_id INTEGER REFERENCES research_series (id),
  direction_id INTEGER REFERENCES search_directions (id),
  stage TEXT NOT NULL CHECK (stage IN (${sqlIn(RESEARCH_STAGES)})),
  status TEXT NOT NULL CHECK (status IN (${sqlIn(STEP_STATUSES)})),
  queries_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT,
  error TEXT,
  exhausted INTEGER NOT NULL DEFAULT 0 CHECK (exhausted IN (0, 1)),
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX research_steps_run ON research_steps (run_id);

CREATE TABLE job_assessments (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  run_id INTEGER REFERENCES search_runs (id),
  interest TEXT NOT NULL CHECK (interest IN (${sqlIn(ASSESSMENT_INTEREST)})),
  constraints_fit TEXT NOT NULL CHECK (constraints_fit IN (${sqlIn(ASSESSMENT_FIT)})),
  confirmation TEXT NOT NULL CHECK (confirmation IN (${sqlIn(ASSESSMENT_CONFIRMATION)})),
  reasons_json TEXT NOT NULL DEFAULT '[]',
  components_json TEXT NOT NULL DEFAULT '{}',
  version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX job_assessments_job ON job_assessments (job_id);

CREATE TRIGGER companies_feedback_insert AFTER INSERT ON companies
  WHEN NEW.rating IS NOT NULL OR NEW.note IS NOT NULL
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'company'; END;
CREATE TRIGGER companies_feedback_update AFTER UPDATE ON companies
  WHEN OLD.rating IS NOT NEW.rating OR OLD.note IS NOT NEW.note
    OR ((NEW.rating IS NOT NULL OR NEW.note IS NOT NULL) AND (
      OLD.name IS NOT NEW.name OR OLD.product IS NOT NEW.product OR OLD.industry IS NOT NEW.industry
      OR OLD.product_type IS NOT NEW.product_type OR OLD.facts_json IS NOT NEW.facts_json))
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'company'; END;
CREATE TRIGGER companies_feedback_delete AFTER DELETE ON companies
  WHEN OLD.rating IS NOT NULL OR OLD.note IS NOT NULL
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'company'; END;

CREATE TRIGGER jobs_feedback_insert AFTER INSERT ON jobs
  WHEN NEW.rating IS NOT NULL OR NEW.note IS NOT NULL
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'job'; END;
CREATE TRIGGER jobs_feedback_update AFTER UPDATE ON jobs
  WHEN OLD.rating IS NOT NEW.rating OR OLD.note IS NOT NEW.note
    OR ((NEW.rating IS NOT NULL OR NEW.note IS NOT NULL) AND (
      OLD.title IS NOT NEW.title OR OLD.brief_json IS NOT NEW.brief_json))
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'job'; END;
CREATE TRIGGER jobs_feedback_delete AFTER DELETE ON jobs
  WHEN OLD.rating IS NOT NULL OR OLD.note IS NOT NULL
  BEGIN UPDATE feedback_revisions SET revision = revision + 1 WHERE kind = 'job'; END;
`

/** Longest company name accepted when added by hand. */
export const COMPANY_NAME_MAX = 200

/** Company row plus the number of linked jobs. */
const COMPANY_SELECT = `SELECT c.*, (SELECT COUNT(*) FROM jobs j WHERE j.company_id = c.id) AS job_count FROM companies c`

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
  SCHEMA_V6,
  (app) => {
    app.db.exec(SCHEMA_V7)
    // No-op for a new database: its profile row is created by seed() after migrations.
    app.db.prepare(`UPDATE profile SET criteria_json = ? WHERE id = 1`).run(JSON.stringify(DEFAULT_CRITERIA))
  },
  (app) => {
    const now = new Date().toISOString()
    // Named parameters are not supported by exec(); :now is replaced with a quoted constant.
    app.db.exec(SCHEMA_V8.replaceAll(':now', `'${now}'`))
    // Existing jobs: link to a company, keep the brief, salary and validity they already had. No web requests.
    for (const r of app.db
      .prepare(`SELECT id, company, finding_json, is_demo, last_seen_at FROM jobs`)
      .all() as Row[]) {
      const parsed = JobFinding.safeParse(json<unknown>(r.finding_json, null))
      const companyId = app.companyIdFor(String(r.company), 'search', r.is_demo === 1, now)
      if (!parsed.success) {
        app.db.prepare(`UPDATE jobs SET company_id = ? WHERE id = ?`).run(companyId, Number(r.id))
        continue
      }
      app.applyFinding(Number(r.id), companyId, parsed.data, String(r.last_seen_at))
    }
  }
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

  /** `migrateTo` (tests only) stops at an older schema version, to test later migrations on real old data. */
  constructor(file: string, options: { migrateTo?: number } = {}) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate(options.migrateTo ?? MIGRATIONS.length)
    this.db.exec('PRAGMA foreign_keys = ON')
    if (options.migrateTo === undefined) this.seed()
  }

  close(): void {
    this.db.close()
  }

  /** Applies pending migrations in one transaction each; foreign keys are off while tables are rebuilt. */
  private migrate(target: number): void {
    const current = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version)
    if (current >= target) return
    this.db.exec('PRAGMA foreign_keys = OFF')
    for (let version = current; version < target; version++) {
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

  /**
   * Creates the single profile row when it is missing. Companies are never seeded: the status list holds
   * only what the user (or an earlier version, kept by migration) put there, and a removed entry stays removed.
   */
  private seed(): void {
    const now = new Date().toISOString()
    const p = DEFAULT_PREFERENCES
    this.db
      .prepare(
        `INSERT OR IGNORE INTO profile (id, countries_json, min_salary, currency, wishes, criteria_json, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)`
      )
      .run(JSON.stringify(p.countries), p.minSalary, p.currency, p.wishes, JSON.stringify(DEFAULT_CRITERIA), now)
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
      },
      criteria: normalizeCriteria(json<unknown>(r.criteria_json, null))
    }
  }

  /** The search rules as stored; a missing value means no rules, never a hidden default. */
  getCriteria(): SearchCriteria {
    const r = this.db.prepare(`SELECT criteria_json FROM profile WHERE id = 1`).get() as Row
    return normalizeCriteria(json<unknown>(r.criteria_json, null))
  }

  saveCriteria(input: unknown): void {
    this.db
      .prepare(`UPDATE profile SET criteria_json = ?, updated_at = ? WHERE id = 1`)
      .run(JSON.stringify(normalizeCriteria(input)), new Date().toISOString())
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

  /** The status list (blacklist, known, needs clarification) that goes into the search prompt. */
  listCompanies(): CompanyListEntry[] {
    return (
      this.db
        .prepare(`SELECT name, status, reason FROM companies WHERE status IS NOT NULL ORDER BY name`)
        .all() as Row[]
    ).map((r) => ({
      name: String(r.name),
      status: r.status as CompanyListStatus,
      reason: String(r.reason)
    }))
  }

  /** List status of a company by normalized name; null if it has none. Similar names are never merged. */
  companyStatus(name: string): CompanyListStatus | null {
    const r = this.db.prepare(`SELECT status FROM companies WHERE normalized_name = ?`).get(normalizeCompany(name)) as
      Row | undefined
    return r && typeof r.status === 'string' ? (r.status as CompanyListStatus) : null
  }

  /**
   * Id of the company with exactly this normalized name, created if missing. Matching is exact on the
   * normalized name only (legal suffixes and punctuation ignored): "Peec AI" and "Peak AI" stay two companies.
   */
  companyIdFor(name: string, origin: CompanyOrigin, isDemo = false, now = new Date().toISOString()): number {
    const normalized = normalizeCompany(name) || name.trim().toLowerCase()
    const found = this.db.prepare(`SELECT id FROM companies WHERE normalized_name = ?`).get(normalized) as
      Row | undefined
    if (found) return Number(found.id)
    const r = this.db
      .prepare(
        `INSERT INTO companies (name, normalized_name, origin, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name.trim(), normalized, origin, isDemo ? 1 : 0, now, now)
    return Number(r.lastInsertRowid)
  }

  /** Puts a company on the status list (or takes it off with null). Rating and note are not touched. */
  setCompanyListStatus(name: string, status: CompanyListStatus | null, reason = ''): number {
    const id = this.companyIdFor(name, 'user')
    this.db
      .prepare(`UPDATE companies SET status = ?, reason = ?, updated_at = ? WHERE id = ?`)
      .run(status, status ? reason : '', new Date().toISOString(), id)
    return id
  }

  getCompany(id: number): CompanyRecord | null {
    const r = this.db.prepare(`${COMPANY_SELECT} WHERE c.id = ?`).get(id) as Row | undefined
    return r ? toCompanyRecord(r) : null
  }

  listCompanyRecords(): CompanyRecord[] {
    return (this.db.prepare(`${COMPANY_SELECT} ORDER BY c.name COLLATE NOCASE`).all() as Row[]).map(toCompanyRecord)
  }

  /**
   * Adds a company by name only (website and facts stay unknown; nothing is looked up).
   * A name that normalizes to an existing company is refused, so "Acme" and "Acme GmbH" do not become two cards.
   */
  addCompany(name: string, now = new Date()): number {
    const clean = String(name ?? '')
      .trim()
      .replace(/\s+/g, ' ')
    if (!clean) throw appError('companyNameEmpty')
    if (clean.length > COMPANY_NAME_MAX) throw appError('companyNameTooLong', String(COMPANY_NAME_MAX))
    const existing = this.db
      .prepare(`SELECT name FROM companies WHERE normalized_name = ?`)
      .get(normalizeCompany(clean) || clean.toLowerCase()) as Row | undefined
    if (existing) throw appError('companyExists', String(existing.name))
    return this.companyIdFor(clean, 'user', false, now.toISOString())
  }

  /** Status list entry of a company by id (null = off the list). Rating and note are not touched. */
  setCompanyListStatusById(id: number, status: CompanyListStatus | null, reason: string, now = new Date()): void {
    if (status !== null && !COMPANY_LIST_STATUSES.includes(status)) throw appError('unknownStatus')
    this.changeOne(
      `UPDATE companies SET status = ?, reason = ?, updated_at = ? WHERE id = ?`,
      status,
      status
        ? String(reason ?? '')
            .trim()
            .slice(0, 500)
        : '',
      now.toISOString(),
      id
    )
  }

  /** 1–4 stars or null to clear. Does not change the list status: a low rating is not a blacklist. */
  setCompanyRating(id: number, rating: number | null, now = new Date()): void {
    if (rating !== null && !isCompanyRating(rating)) throw appError('badRating')
    this.changeOne(
      `UPDATE companies SET rating = ?, feedback_updated_at = ?, updated_at = ? WHERE id = ?`,
      rating,
      now.toISOString(),
      now.toISOString(),
      id
    )
  }

  setCompanyNote(id: number, note: string | null, now = new Date()): void {
    this.changeOne(
      `UPDATE companies SET note = ?, feedback_updated_at = ?, updated_at = ? WHERE id = ?`,
      cleanNote(note),
      now.toISOString(),
      now.toISOString(),
      id
    )
  }

  /** Current revision of the inputs of a preference profile; changes on every relevant edit (triggers). */
  feedbackRevision(kind: ProfileKind): number {
    const r = this.db.prepare(`SELECT revision FROM feedback_revisions WHERE kind = ?`).get(kind) as Row
    return Number(r.revision)
  }

  private changeOne(sql: string, ...params: (string | number | null)[]): void {
    const r = this.db.prepare(sql).run(...params)
    if (Number(r.changes) === 0) throw appError('notFound')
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
    this.applyFinding(jobId, this.companyIdFor(finding.company, 'search', isDemo, now), finding, now)
    if (runId !== null)
      this.db
        .prepare(`INSERT OR REPLACE INTO run_jobs (run_id, job_id, change) VALUES (?, ?, ?)`)
        .run(runId, jobId, change)
    return { jobId, change }
  }

  /**
   * Model-side data of a job from a finding: brief, validity, salary facts from the finding, company link
   * (only when the job has none yet). User fields (rating, note, status, dates) are never touched here.
   */
  applyFinding(jobId: number, companyId: number, finding: JobFinding, at: string): void {
    const brief = briefFromFinding(finding, at)
    const validity: JobValidity =
      finding.liveness.status === 'open_confirmed'
        ? 'open'
        : finding.liveness.status === 'closed'
          ? 'closed'
          : 'unconfirmed'
    this.db
      .prepare(
        `UPDATE jobs SET company_id = COALESCE(company_id, ?), brief_json = ?, brief_updated_at = ?,
           validity = ?, validity_reason = ?, validity_checked_at = ? WHERE id = ?`
      )
      .run(companyId, JSON.stringify(brief), at, validity, finding.liveness.reason, at, jobId)
    this.db.prepare(`DELETE FROM salary_facts WHERE job_id = ? AND origin = 'finding'`).run(jobId)
    const insert = this.db.prepare(
      `INSERT INTO salary_facts (job_id, kind, component, min, max, currency, period, country, sources_json, quote, checked_at, origin, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'finding', ?)`
    )
    for (const s of finding.salaries)
      insert.run(
        jobId,
        s.sourceKind,
        s.component,
        s.min,
        s.max,
        s.currency,
        s.period,
        s.country,
        JSON.stringify([{ url: s.sourceUrl, checkedAt: s.checkedAt }]),
        s.quote,
        s.checkedAt,
        at
      )
  }

  jobSalaries(jobId: number): SalaryFact[] {
    return (this.db.prepare(`SELECT * FROM salary_facts WHERE job_id = ? ORDER BY id`).all(jobId) as Row[]).map(
      (r) => ({
        id: Number(r.id),
        kind: r.kind as SalaryFact['kind'],
        component: r.component as SalaryFact['component'],
        min: typeof r.min === 'number' ? r.min : null,
        max: typeof r.max === 'number' ? r.max : null,
        currency: String(r.currency),
        period: r.period as SalaryFact['period'],
        country: String(r.country),
        level: typeof r.level === 'string' ? r.level : null,
        sources: json(r.sources_json, []),
        quote: String(r.quote),
        checkedAt: String(r.checked_at),
        confidence: typeof r.confidence === 'string' ? (r.confidence as SalaryFact['confidence']) : null,
        origin: r.origin === 'research' ? 'research' : 'finding'
      })
    )
  }

  /** 1–5 stars or null to clear. Independent of validity, application status and the company's rating. */
  setJobRating(id: number, rating: number | null, now = new Date()): void {
    if (rating !== null && !isJobRating(rating)) throw appError('badRating')
    this.changeOne(`UPDATE jobs SET rating = ?, feedback_updated_at = ? WHERE id = ?`, rating, now.toISOString(), id)
  }

  setJobNote(id: number, note: string | null, now = new Date()): void {
    this.changeOne(
      `UPDATE jobs SET note = ?, feedback_updated_at = ? WHERE id = ?`,
      cleanNote(note),
      now.toISOString(),
      id
    )
  }

  setJobValidity(id: number, validity: JobValidity, reason: string | null, now = new Date()): void {
    if (!JOB_VALIDITY.includes(validity)) throw appError('badValidity')
    this.changeOne(
      `UPDATE jobs SET validity = ?, validity_reason = ?, validity_checked_at = ? WHERE id = ?`,
      validity,
      reason,
      now.toISOString(),
      id
    )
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
    finding,
    companyId: typeof r.company_id === 'number' ? r.company_id : null,
    rating: isJobRating(r.rating) ? r.rating : null,
    note: typeof r.note === 'string' ? r.note : null,
    validity: JOB_VALIDITY.find((v) => v === r.validity) ?? 'unchecked',
    validityReason: typeof r.validity_reason === 'string' ? r.validity_reason : null,
    brief: parseJson(JobBrief, r.brief_json)
  }
}

function toCompanyRecord(r: Row): CompanyRecord {
  return {
    id: Number(r.id),
    name: String(r.name),
    status: typeof r.status === 'string' ? (r.status as CompanyListStatus) : null,
    reason: String(r.reason ?? ''),
    website: typeof r.website === 'string' ? r.website : null,
    product: typeof r.product === 'string' ? r.product : null,
    industry: typeof r.industry === 'string' ? r.industry : null,
    productType: typeof r.product_type === 'string' ? r.product_type : null,
    facts: parseJson(CompanyFacts, r.facts_json) ?? EMPTY_COMPANY_FACTS,
    factsUpdatedAt: typeof r.facts_updated_at === 'string' ? r.facts_updated_at : null,
    note: typeof r.note === 'string' ? r.note : null,
    rating: isCompanyRating(r.rating) ? r.rating : null,
    origin: COMPANY_ORIGINS.find((o) => o === r.origin) ?? 'legacy_list',
    isDemo: r.is_demo === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    jobCount: Number(r.job_count ?? 0)
  }
}

/** A JSON column validated with its schema; null when missing or invalid. */
function parseJson<T>(
  schema: { safeParse(x: unknown): { success: true; data: T } | { success: false } },
  value: unknown
): T | null {
  const parsed = schema.safeParse(json<unknown>(value, null))
  return parsed.success ? parsed.data : null
}

/** Trimmed note; empty = no note. */
function cleanNote(note: string | null): string | null {
  const text = typeof note === 'string' ? note.trim().slice(0, 5000) : ''
  return text || null
}
