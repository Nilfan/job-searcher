import type { DatabaseSync } from 'node:sqlite'
import { RejectedCandidate, StoredJobFinding, upgradeRejectedReason } from '../../shared/search/result'
import { briefFromFinding } from '../search/brief'
import { DEFAULT_CRITERIA } from '../search/defaults'
import { droppedKey, normalizeCompany } from './normalize'

/**
 * Schema versions 1–8, from before the app used Drizzle. FROZEN: never edit these, add a Drizzle migration
 * instead (see migrate.ts). They run on PRAGMA user_version, one transaction each.
 * Enum lists in CHECK constraints are written out as they were at that version (never taken from live constants).
 * Their data steps use plain SQL on purpose: they must keep working against the schema of their own version,
 * whatever the current Drizzle schema looks like later.
 */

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
  rating INTEGER CHECK (rating IS NULL OR rating IN (1, 2, 3, 4)),
  feedback_updated_at TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('legacy_list', 'search', 'user')),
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
ALTER TABLE jobs ADD COLUMN rating INTEGER CHECK (rating IS NULL OR rating IN (1, 2, 3, 4, 5));
ALTER TABLE jobs ADD COLUMN note TEXT;
ALTER TABLE jobs ADD COLUMN feedback_updated_at TEXT;
ALTER TABLE jobs ADD COLUMN validity TEXT NOT NULL DEFAULT 'unchecked' CHECK (validity IN ('unchecked', 'open', 'unconfirmed', 'closed', 'wrong_location', 'duplicate', 'source_unavailable'));
ALTER TABLE jobs ADD COLUMN validity_reason TEXT;
ALTER TABLE jobs ADD COLUMN validity_checked_at TEXT;
ALTER TABLE jobs ADD COLUMN brief_json TEXT;
ALTER TABLE jobs ADD COLUMN brief_updated_at TEXT;
CREATE INDEX jobs_company ON jobs (company_id);

CREATE TABLE salary_facts (
  id INTEGER PRIMARY KEY,
  job_id INTEGER REFERENCES jobs (id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('job_posting_range', 'company_salary_guide', 'comparable_role', 'employee_reported', 'market_reference', 'estimate')),
  component TEXT NOT NULL CHECK (component IN ('base', 'bonus', 'equity', 'total_compensation', 'b2b_rate')),
  min REAL,
  max REAL,
  currency TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('year', 'month', 'day', 'hour')),
  country TEXT NOT NULL,
  level TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  quote TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL,
  confidence TEXT CHECK (confidence IS NULL OR confidence IN ('high', 'medium', 'low')),
  origin TEXT NOT NULL CHECK (origin IN ('finding', 'research')),
  created_at TEXT NOT NULL,
  CHECK (job_id IS NOT NULL OR company_id IS NOT NULL)
);
CREATE INDEX salary_facts_job ON salary_facts (job_id);
CREATE INDEX salary_facts_company ON salary_facts (company_id);

CREATE TABLE feedback_revisions (
  kind TEXT PRIMARY KEY CHECK (kind IN ('company', 'job')),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO feedback_revisions (kind, revision) VALUES ('company', 0), ('job', 0);

CREATE TABLE preference_profiles (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('company', 'job')),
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
  mode TEXT NOT NULL CHECK (mode IN ('auto', 'choose', 'custom')),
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
  stage TEXT NOT NULL CHECK (stage IN ('plan', 'discovery', 'verification', 'salary', 'ranking')),
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed', 'cancelled')),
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
  interest TEXT NOT NULL CHECK (interest IN ('high', 'medium', 'low', 'unknown')),
  constraints_fit TEXT NOT NULL CHECK (constraints_fit IN ('fits', 'violates', 'unclear')),
  confirmation TEXT NOT NULL CHECK (confirmation IN ('confirmed', 'partial', 'unconfirmed')),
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

type Row = Record<string, unknown>
const json = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === 'string' ? (JSON.parse(value) as T) : fallback
  } catch {
    return fallback
  }
}

/** Reads a stored rejected candidate; older runs lack summary/locations/techStack. */
export function readRejected(x: unknown): RejectedCandidate[] {
  const raw = { summary: '', locations: [], techStack: [], ...(x as object) } as Record<string, unknown>
  if (typeof raw.reason === 'string') raw.reason = upgradeRejectedReason(raw.reason)
  const parsed = RejectedCandidate.safeParse(raw)
  return parsed.success ? [parsed.data] : []
}

/** v4 data step: candidates dropped by earlier runs move into dropped_jobs (as the v4 app stored them). */
function moveDroppedV4(db: DatabaseSync): void {
  const upsert = db.prepare(
    `INSERT INTO dropped_jobs (key, company, title, url, reason, details, summary, locations_json, tech_stack_json, first_seen_at, last_seen_at, last_run_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET
       company = excluded.company, title = excluded.title, url = excluded.url, reason = excluded.reason,
       details = excluded.details, summary = excluded.summary, locations_json = excluded.locations_json,
       tech_stack_json = excluded.tech_stack_json, last_seen_at = excluded.last_seen_at,
       last_run_id = excluded.last_run_id, times_seen = times_seen + 1`
  )
  for (const r of db.prepare(`SELECT id, started_at, rejected_json FROM search_runs ORDER BY id`).all() as Row[]) {
    const t = new Date(String(r.started_at)).toISOString()
    for (const c of json<unknown[]>(r.rejected_json, []).flatMap(readRejected)) {
      if (c.reason === 'already_seen') continue
      upsert.run(
        droppedKey(c),
        c.company,
        c.title,
        c.url,
        c.reason,
        c.details,
        c.summary,
        JSON.stringify(c.locations),
        JSON.stringify(c.techStack),
        t,
        t,
        Number(r.id)
      )
    }
  }
}

/** v8 data step: link every job to a company, and keep its brief, validity and salary from the stored finding. */
function linkJobsV8(db: DatabaseSync, now: string): void {
  const findCompany = db.prepare(`SELECT id FROM companies WHERE normalized_name = ?`)
  const insertCompany = db.prepare(
    `INSERT INTO companies (name, normalized_name, origin, is_demo, created_at, updated_at) VALUES (?, ?, 'search', ?, ?, ?)`
  )
  const insertSalary = db.prepare(
    `INSERT INTO salary_facts (job_id, kind, component, min, max, currency, period, country, sources_json, quote, checked_at, origin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'finding', ?)`
  )
  for (const r of db.prepare(`SELECT id, company, finding_json, is_demo, last_seen_at FROM jobs`).all() as Row[]) {
    const name = String(r.company)
    const normalized = normalizeCompany(name) || name.trim().toLowerCase()
    const found = findCompany.get(normalized) as Row | undefined
    const companyId = found
      ? Number(found.id)
      : Number(insertCompany.run(name.trim(), normalized, r.is_demo === 1 ? 1 : 0, now, now).lastInsertRowid)
    const parsed = StoredJobFinding.safeParse(json<unknown>(r.finding_json, null))
    if (!parsed.success) {
      db.prepare(`UPDATE jobs SET company_id = ? WHERE id = ?`).run(companyId, Number(r.id))
      continue
    }
    const finding = parsed.data
    const at = String(r.last_seen_at)
    const validity =
      finding.liveness.status === 'open_confirmed'
        ? 'open'
        : finding.liveness.status === 'closed'
          ? 'closed'
          : 'unconfirmed'
    db.prepare(
      `UPDATE jobs SET company_id = ?, brief_json = ?, brief_updated_at = ?, validity = ?, validity_reason = ?, validity_checked_at = ? WHERE id = ?`
    ).run(
      companyId,
      JSON.stringify(briefFromFinding(finding, at)),
      at,
      validity,
      finding.liveness.reason,
      at,
      Number(r.id)
    )
    for (const s of finding.salaries)
      insertSalary.run(
        Number(r.id),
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
}

type LegacyMigration = string | ((db: DatabaseSync) => void)

export const LEGACY_MIGRATIONS: LegacyMigration[] = [
  SCHEMA_V1,
  SCHEMA_V2,
  SCHEMA_V3,
  (db) => {
    db.exec(SCHEMA_V4)
    moveDroppedV4(db)
  },
  SCHEMA_V5,
  SCHEMA_V6,
  (db) => {
    db.exec(SCHEMA_V7)
    // No-op for a new database: its profile row is created by the seed after migrations.
    db.prepare(`UPDATE profile SET criteria_json = ? WHERE id = 1`).run(JSON.stringify(DEFAULT_CRITERIA))
  },
  (db) => {
    const now = new Date().toISOString()
    // Named parameters are not supported by exec(); :now is replaced with a quoted constant.
    db.exec(SCHEMA_V8.replaceAll(':now', `'${now}'`))
    linkJobsV8(db, now)
  }
]

/** The last schema version managed by these frozen migrations; Drizzle migrations start from it. */
export const LEGACY_VERSION = LEGACY_MIGRATIONS.length
