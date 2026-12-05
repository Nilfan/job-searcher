import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { errorMessage, parseErrorMessage } from '../src/shared/errors'
import { AppDb, today } from '../src/main/db'
import { SettingsStore } from '../src/main/settings'
import { makeTranslate, translateError } from '../src/renderer/src/shared/i18n/translate'
import { makeJob } from './fixtures'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-v2-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** The jobs schema as it was shipped before this change (schema version 0/1, 3 statuses, no dates). */
const OLD_DB = `
CREATE TABLE search_runs (id INTEGER PRIMARY KEY, status TEXT NOT NULL, adapter TEXT NOT NULL, model TEXT,
  started_at TEXT NOT NULL, finished_at TEXT, error TEXT, notes TEXT, queries_json TEXT NOT NULL DEFAULT '[]',
  rejected_json TEXT NOT NULL DEFAULT '[]', raw_output TEXT);
CREATE TABLE jobs (id INTEGER PRIMARY KEY, company TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL,
  normalized_url TEXT NOT NULL UNIQUE, ats_provider TEXT, ats_job_id TEXT, tech_stack_json TEXT NOT NULL,
  finding_json TEXT NOT NULL, user_status TEXT CHECK (user_status IN ('applied', 'rejected', 'interview')),
  is_demo INTEGER NOT NULL DEFAULT 0, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
CREATE UNIQUE INDEX jobs_ats ON jobs (ats_provider, ats_job_id) WHERE ats_job_id IS NOT NULL;
CREATE TABLE run_jobs (run_id INTEGER NOT NULL REFERENCES search_runs (id), job_id INTEGER NOT NULL REFERENCES jobs (id),
  change TEXT NOT NULL CHECK (change IN ('new', 'seen')), PRIMARY KEY (run_id, job_id));
`

describe('migration of an existing database', () => {
  it('keeps jobs, statuses and run links, and adds the new status and dates', () => {
    const file = join(dir, 'app.db')
    const old = new DatabaseSync(file)
    old.exec(OLD_DB)
    old
      .prepare(
        `INSERT INTO search_runs (id, status, adapter, started_at, rejected_json) VALUES (1, 'completed', 'codex', '2026-11-30T10:00:00Z', ?)`
      )
      .run(
        // Stored before "summary/locations/techStack" existed.
        JSON.stringify([
          { company: 'Acme', title: 'FE', url: 'https://acme.dev/jobs/1', reason: 'salary', details: 'Below target' },
          { company: 'Dup', title: 'FE', url: 'https://dup.dev/1', reason: 'already_seen', details: 'seen' }
        ])
      )
    old
      .prepare(
        `INSERT INTO jobs (id, company, title, url, normalized_url, ats_provider, ats_job_id, tech_stack_json, finding_json, user_status, first_seen_at, last_seen_at)
         VALUES (7, 'Example', 'Senior FE', ?, ?, 'ashby', '123', '["React"]', ?, 'applied', '2026-11-30T10:00:00Z', '2026-11-30T10:00:00Z')`
      )
      .run(makeJob().url, makeJob().url, JSON.stringify(makeJob()))
    old.exec(`INSERT INTO run_jobs VALUES (1, 7, 'new')`)
    old.close()

    const db = new AppDb(file)
    expect(db.schemaVersion).toBe(8)
    const [job] = db.listJobs()
    expect(job).toMatchObject({ id: 7, status: 'applied', appliedAt: null, rejectedAt: null })
    expect(db.getRun(1)?.jobs.map((j) => j.id)).toEqual([7])
    // Dropped candidates of old runs are moved into "Dropped jobs" (duplicates are not).
    expect(db.listDropped()).toMatchObject([{ company: 'Acme', reason: 'salary', summary: '', timesSeen: 1 }])
    expect(db.getRun(1)?.rejected).toHaveLength(2)
    db.setJobStatus(7, 'not_suitable')
    expect(db.listJobs()[0].status).toBe('not_suitable')
    db.close()

    // Reopening does not migrate again.
    const again = new AppDb(file)
    expect(again.schemaVersion).toBe(8)
    expect(again.listJobs()).toHaveLength(1)
    again.close()
  })
})

describe('status dates', () => {
  let db: AppDb
  let id: number
  beforeEach(() => {
    db = new AppDb(join(dir, 'app.db'))
    id = db.upsertJob(db.startRun('fake', null), makeJob(), true).jobId
  })
  afterEach(() => db.close())

  it('sets the applied day on "applied" and the rejection day on "rejected", keeping both', () => {
    db.setJobStatus(id, 'applied', '2026-11-20')
    expect(db.listJobs()[0]).toMatchObject({ status: 'applied', appliedAt: '2026-11-20', rejectedAt: null })
    db.setJobStatus(id, 'interview', '2026-11-25')
    expect(db.listJobs()[0]).toMatchObject({ status: 'interview', appliedAt: '2026-11-20', rejectedAt: null })
    db.setJobStatus(id, 'rejected', '2026-12-01')
    expect(db.listJobs()[0]).toMatchObject({ status: 'rejected', appliedAt: '2026-11-20', rejectedAt: '2026-12-01' })
  })

  it('never overwrites an existing date when the status is set again', () => {
    db.setJobDate(id, 'appliedAt', '2026-10-01')
    db.setJobStatus(id, 'applied', '2026-11-20')
    expect(db.listJobs()[0].appliedAt).toBe('2026-10-01')
  })

  it('keeps dates when the status is cleared or set to not suitable', () => {
    db.setJobStatus(id, 'applied', '2026-11-20')
    db.setJobStatus(id, null)
    expect(db.listJobs()[0]).toMatchObject({ status: null, appliedAt: '2026-11-20' })
    db.setJobStatus(id, 'not_suitable')
    expect(db.listJobs()[0]).toMatchObject({ status: 'not_suitable', appliedAt: '2026-11-20' })
  })

  it('lets the user edit and clear dates, and rejects invalid ones', () => {
    db.setJobDate(id, 'rejectedAt', '2026-12-05')
    expect(db.listJobs()[0].rejectedAt).toBe('2026-12-05')
    db.setJobDate(id, 'rejectedAt', null)
    expect(db.listJobs()[0].rejectedAt).toBeNull()
    expect(() => db.setJobDate(id, 'appliedAt', '05.12.2026')).toThrow(/E:badDate/)
    expect(() => db.setJobDate(id, 'appliedAt', "2026-12-05'; DROP TABLE jobs; --")).toThrow(/E:badDate/)
    expect(() => db.setJobDate(id, 'nope' as never, '2026-12-05')).toThrow(/E:badDate/)
  })

  it('uses the local calendar day by default', () => {
    expect(today(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
    db.setJobStatus(id, 'applied')
    expect(db.listJobs()[0].appliedAt).toBe(today())
  })
})

describe('settings language', () => {
  it('defaults to English and is kept when chat settings change', () => {
    const file = join(dir, 'settings.json')
    const store = new SettingsStore(file)
    expect(store.getLanguage()).toBe('en')
    store.setLanguage('ru')
    store.set({ model: 'gpt-6.2-sol', reasoningEffort: 'low' })
    expect(store.getLanguage()).toBe('ru')
    expect(store.get()).toEqual({ model: 'gpt-6.2-sol', reasoningEffort: 'low' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      model: 'gpt-6.2-sol',
      reasoningEffort: 'low',
      language: 'ru',
      theme: 'system',
      // Plan 8.2: the account of the test chat and Claude's own model settings.
      provider: 'openai',
      claude: { model: null, reasoningEffort: null },
      claudeConnected: true
    })
  })
})

describe('settings theme', () => {
  it('defaults to system, is saved, and falls back to system for an unknown value', () => {
    const file = join(dir, 'settings.json')
    const store = new SettingsStore(file)
    expect(store.getTheme()).toBe('system')
    store.setTheme('dark')
    store.setLanguage('ru')
    expect(new SettingsStore(file).getTheme()).toBe('dark')
    writeFileSync(file, JSON.stringify({ language: 'ru', theme: 'sepia' }))
    expect(store.getTheme()).toBe('system')
    expect(store.getLanguage()).toBe('ru')
  })
})

describe('error codes and translations', () => {
  it('round-trips codes with details and translates them', () => {
    const msg = errorMessage('usageLimit', 'limit hit')
    expect(parseErrorMessage(`Error invoking remote method 'search:start': Error: ${msg}`)).toEqual({
      code: 'usageLimit',
      detail: 'limit hit'
    })
    const en = makeTranslate('en')
    const ru = makeTranslate('ru')
    expect(translateError(en, new Error(`Error invoking remote method 'x': Error: ${msg}`))).toBe(
      'The plan usage limit of the AI account this task used is reached. Try again later. (limit hit)'
    )
    expect(translateError(ru, errorMessage('needCountry'))).toBe(
      'Укажите хотя бы одну страну в разделе «Обо мне и резюме».'
    )
    expect(translateError(en, 'plain text from Codex')).toBe('plain text from Codex')
    expect(ru('status.not_suitable')).toBe('Неподходящая вакансия')
    expect(en('jobs.tab.unsuitable', { n: 3 })).toBe('Unsuitable (3)')
  })
})
