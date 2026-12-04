import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb, normalizeCompany, normalizeUrl } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { LEGACY_COMPANIES, LIST_COMPANIES, makeJob, makeResult, NOW } from './fixtures'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-v8-'))
  file = join(dir, 'app.db')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A schema-v7 database with the kinds of data a real user has: list, jobs, statuses, runs, schedules. */
function makeV7(): void {
  const v7 = new AppDb(file, { migrateTo: 7 })
  const d = v7.client
  d.exec(
    `INSERT INTO profile (id, resume_file_name, resume_text, countries_json, min_salary, currency, wishes, criteria_json, updated_at)
     VALUES (1, 'cv.pdf', 'Senior Frontend', '["Germany"]', 90000, 'EUR', 'wish', '{}', '${NOW}')`
  )
  const company = d.prepare(`INSERT INTO companies (id, name, normalized_name, status, reason) VALUES (?, ?, ?, ?, ?)`)
  LEGACY_COMPANIES.forEach((c, i) => company.run(10 + i, c.name, normalizeCompany(c.name), c.status, c.reason))
  d.exec(
    `INSERT INTO search_runs (id, status, adapter, started_at, prompt) VALUES (3, 'completed', 'codex', '${NOW}', 'p')`
  )
  const job = d.prepare(
    `INSERT INTO jobs (id, company, title, url, normalized_url, ats_provider, ats_job_id, tech_stack_json, finding_json,
       user_status, applied_at, is_demo, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?)`
  )
  const add = (id: number, f: ReturnType<typeof makeJob>, status: string | null, demo = 0) =>
    job.run(
      id,
      f.company,
      f.title,
      f.url,
      normalizeUrl(f.url),
      f.atsProvider,
      f.atsJobId,
      // Findings of that time had no posting facts (Stage 7).
      JSON.stringify({ ...f, posting: undefined }),
      status,
      status === 'applied' ? '2026-11-20' : null,
      demo,
      NOW,
      NOW
    )
  add(21, makeJob({ company: 'Peec AI GmbH' }), 'applied')
  add(22, makeJob({ company: 'Nova', url: 'https://nova.dev/1', atsJobId: 'n1' }), 'not_suitable')
  add(
    23,
    makeJob({
      company: 'Closed Co',
      url: 'https://closed.dev/1',
      atsJobId: 'c1',
      liveness: { status: 'closed', reason: 'No longer accepting applications', evidence: [] },
      salaries: [],
      productFit: { domain: '', userScenario: null, evidence: [] },
      experienceMatch: { matches: [], gaps: [] }
    }),
    null
  )
  add(24, makeJob({ company: 'Demo Inc (DEMO)', url: 'https://demo.invalid/1', atsJobId: 'd1' }), null, 1)
  d.exec(`INSERT INTO run_jobs VALUES (3, 21, 'new'), (3, 22, 'new')`)
  d.exec(
    `INSERT INTO schedules (id, kind, dates_json, weekdays_json, time, enabled, created_at, updated_at, last_handled_at)
     VALUES (5, 'weekly', '[]', '[1]', '09:00', 1, '${NOW}', '${NOW}', '${NOW}')`
  )
  v7.close()
}

describe('migration v7 → v8 on existing data', () => {
  it('keeps ids, list statuses, jobs, statuses, dates, runs, schedules and the resume', () => {
    makeV7()
    const db = new AppDb(file)
    expect(db.schemaVersion).toBe(8)

    // Plan 3.10: reasons stay as history only; "needs_clarification" became the ambiguous-name mark.
    expect(db.listCompanies()).toEqual(expect.arrayContaining(LIST_COMPANIES))
    expect(db.getCompany(13)).toMatchObject({
      name: 'Peak AI',
      status: 'known',
      nameAmbiguous: true,
      legacyReason: 'Name variant; do not merge with Peec AI'
    })
    expect(db.getCompany(10)).toMatchObject({ name: 'Langfuse', status: 'rejected', origin: 'legacy_list' })

    const jobs = new Map(db.listJobs().map((j) => [j.id, j]))
    expect([...jobs.keys()].sort()).toEqual([21, 22, 23, 24])
    expect(jobs.get(21)).toMatchObject({ status: 'applied', appliedAt: '2026-11-20', company: 'Peec AI GmbH' })
    expect(jobs.get(22)?.status).toBe('not_suitable')
    expect(db.getRun(3)?.jobs.map((j) => j.id)).toEqual([21, 22])
    expect(db.listSchedules().map((s) => s.id)).toEqual([5])
    expect(db.getResume()?.text).toBe('Senior Frontend')
    expect(db.client.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    db.close()
  })

  it('links jobs to companies by exact normalized name, keeping the old display name', () => {
    makeV7()
    const db = new AppDb(file)
    const jobs = new Map(db.listJobs().map((j) => [j.id, j]))
    expect(jobs.get(21)?.companyId).toBe(12) // "Peec AI GmbH" → the "Peec AI" list entry, not "Peak AI"
    const nova = db.getCompany(jobs.get(22)!.companyId!)
    expect(nova).toMatchObject({ name: 'Nova', status: 'known', statusSource: null, origin: 'search', rating: null })
    expect(db.getCompany(jobs.get(24)!.companyId!)?.isDemo).toBe(true)
    // New companies start as Known, like every company; the listed statuses keep their meaning.
    expect(db.listCompanies()).toContainEqual({ name: 'Nova', status: 'known' })
    expect(db.companyStatus('Langfuse')).toBe('rejected')
    db.close()
  })

  it('builds briefs, validity and salary facts only from the stored finding', () => {
    makeV7()
    const db = new AppDb(file)
    const jobs = new Map(db.listJobs().map((j) => [j.id, j]))
    const brief = jobs.get(21)!.brief!
    expect(brief).toMatchObject({
      role: 'Senior Frontend Engineer',
      product: 'observability',
      techStack: ['React', 'TypeScript', 'D3'],
      frontendTasks: ['Trace waterfall: the user finds the slow span'],
      requirements: ['React'],
      level: null,
      team: null,
      origin: 'finding'
    })
    expect(brief.unknowns).toEqual(
      expect.arrayContaining(['level', 'team', 'autonomy', 'responsibilities', 'conditions'])
    )
    expect(brief.sources[0].url).toBe('https://jobs.ashbyhq.com/example/123')

    const closed = jobs.get(23)!
    expect(closed.validity).toBe('closed')
    expect(closed.brief?.unknowns).toEqual(expect.arrayContaining(['product', 'frontendTasks', 'requirements']))
    expect(jobs.get(21)?.validity).toBe('open')

    expect(db.jobSalaries(21)).toEqual([
      expect.objectContaining({
        kind: 'job_posting_range',
        component: 'base',
        min: 90000,
        max: 110000,
        currency: 'EUR',
        period: 'year',
        country: 'Germany',
        level: null,
        confidence: null,
        origin: 'finding'
      })
    ])
    expect(db.jobSalaries(23)).toEqual([])
    db.close()
  })

  it('never turns model judgements or statuses into user stars', () => {
    makeV7()
    const db = new AppDb(file)
    for (const j of db.listJobs()) expect([j.rating, j.note]).toEqual([null, null])
    for (const c of db.listCompanyRecords()) expect([c.rating, c.note]).toEqual([null, null])
    expect(db.feedbackRevision('job')).toBe(0)
    expect(db.feedbackRevision('company')).toBe(0)
    db.close()
  })

  it('leaves old runs outside any research series and creates no directions or industries', () => {
    makeV7()
    const db = new AppDb(file)
    const count = (sql: string) => Number((db.client.prepare(sql).get() as { n: number }).n)
    expect(count(`SELECT COUNT(*) AS n FROM search_runs WHERE series_id IS NOT NULL`)).toBe(0)
    for (const t of ['research_series', 'search_directions', 'research_steps', 'industries', 'preference_profiles'])
      expect(count(`SELECT COUNT(*) AS n FROM ${t}`)).toBe(0)
    db.close()
  })

  it('reopening does not migrate again or add anything', () => {
    makeV7()
    new AppDb(file).close()
    const db = new AppDb(file)
    expect(db.schemaVersion).toBe(8)
    expect(db.listCompanyRecords()).toHaveLength(LEGACY_COMPANIES.length + 3)
    db.close()
  })

  it('rolls back completely when the migration fails', () => {
    makeV7()
    const broken = new AppDb(file, { migrateTo: 7 })
    broken.client.exec(`CREATE TABLE salary_facts (x INTEGER)`) // makes v8 fail half-way
    broken.close()
    expect(() => new AppDb(file)).toThrow()
    const v7 = new AppDb(file, { migrateTo: 7 })
    expect(v7.schemaVersion).toBe(7)
    const listed = v7.client.prepare(`SELECT COUNT(*) AS n FROM companies WHERE status IS NOT NULL`).get() as {
      n: number
    }
    expect(listed.n).toBe(LEGACY_COMPANIES.length)
    expect(v7.client.prepare(`PRAGMA table_info(jobs)`).all()).not.toContainEqual(
      expect.objectContaining({ name: 'company_id' })
    )
    v7.close()
  })
})

describe('ratings and feedback', () => {
  let db: AppDb
  beforeEach(() => {
    db = new AppDb(file)
    db.setResume('cv.txt', 'Senior Frontend Engineer with React')
  })
  afterEach(() => db.close())

  const storeJob = (over = {}) => db.upsertJob(null, makeJob(over), false).jobId

  it('company rating is 1–4 or null, checked in code and in the schema', () => {
    const id = db.companyIdFor('Acme', 'user')
    db.setCompanyRating(id, 4)
    expect(db.getCompany(id)?.rating).toBe(4)
    for (const bad of [0, 5, 2.5, -1]) expect(() => db.setCompanyRating(id, bad)).toThrow(/E:badRating/)
    expect(() => db.client.prepare(`UPDATE companies SET rating = 5 WHERE id = ?`).run(id)).toThrow()
    expect(() => db.client.prepare(`UPDATE companies SET rating = 2.5 WHERE id = ?`).run(id)).toThrow()
    db.setCompanyRating(id, null)
    expect(db.getCompany(id)?.rating).toBeNull()
  })

  it('job rating is 1–5 or null, checked in code and in the schema', () => {
    const id = storeJob()
    db.setJobRating(id, 5)
    expect(db.listJobs()[0].rating).toBe(5)
    for (const bad of [0, 6, 4.5]) expect(() => db.setJobRating(id, bad)).toThrow(/E:badRating/)
    expect(() => db.client.prepare(`UPDATE jobs SET rating = 6 WHERE id = ?`).run(id)).toThrow()
    db.setJobRating(id, null)
    expect(db.listJobs()[0].rating).toBeNull()
    expect(() => db.setJobRating(999, 3)).toThrow(/E:notFound/)
  })

  it('a low company rating does not blacklist it', () => {
    const id = db.companyIdFor('Acme', 'user')
    db.setCompanyRating(id, 1)
    expect(db.companyStatus('Acme')).toBe('known')
    expect(db.listCompanies()).toEqual([{ name: 'Acme', status: 'known' }])
  })

  it('company and job ratings are independent', () => {
    const jobId = storeJob()
    const companyId = db.listJobs()[0].companyId!
    db.setJobRating(jobId, 2)
    db.setCompanyRating(companyId, 4)
    expect(db.listJobs()[0].rating).toBe(2)
    db.setJobRating(jobId, null)
    expect(db.getCompany(companyId)?.rating).toBe(4)
  })

  it('validity changes and a new observation keep rating, note, status and dates', () => {
    const id = storeJob()
    db.setJobRating(id, 4)
    db.setJobNote(id, '  great product  ')
    db.setJobStatus(id, 'applied', '2026-11-29')
    db.setJobValidity(id, 'source_unavailable', '403')
    expect(() => db.setJobValidity(id, 'gone' as never, null)).toThrow(/E:badValidity/)

    const again = db.upsertJob(
      null,
      makeJob({ title: 'Senior Frontend Engineer II', liveness: { status: 'closed', reason: 'Filled', evidence: [] } }),
      false
    )
    // Stage 6: the significant changes are named.
    expect(again).toEqual({
      jobId: id,
      change: 'seen',
      updates: [
        { field: 'title', from: 'Senior Frontend Engineer', to: 'Senior Frontend Engineer II' },
        { field: 'liveness', from: 'open_confirmed', to: 'closed' }
      ]
    })
    expect(db.listJobs()[0]).toMatchObject({
      rating: 4,
      note: 'great product',
      status: 'applied',
      appliedAt: '2026-11-29',
      validity: 'closed',
      title: 'Senior Frontend Engineer II'
    })
  })

  it('an empty note is no note', () => {
    const id = storeJob()
    db.setJobNote(id, '   ')
    expect(db.listJobs()[0].note).toBeNull()
  })

  it('model suggestions never set stars', async () => {
    const s = new SearchService({
      db,
      adapter: new FakeResearchAdapter(() =>
        JSON.stringify(makeResult([makeJob({ suggestedBucket: 'ready_to_apply' })]))
      ),
      model: () => null,
      canUse: async () => true
    })
    const run = await s.run(() => {})
    expect(run.jobs[0]).toMatchObject({ rating: null, note: null, validity: 'open' })
    expect(db.getCompany(run.jobs[0].companyId!)?.rating).toBeNull()
  })
})

describe('feedback revisions (profile staleness without calling the model)', () => {
  let db: AppDb
  beforeEach(() => {
    db = new AppDb(file)
  })
  afterEach(() => db.close())

  it('job revision changes with rating, note and the brief of a rated job only', () => {
    const { jobId } = db.upsertJob(null, makeJob(), false)
    const rev = () => db.feedbackRevision('job')
    expect(rev()).toBe(0)
    db.upsertJob(null, makeJob({ techStack: ['Angular'] }), false) // unrated: brief change does not matter
    expect(rev()).toBe(0)
    db.setJobRating(jobId, 3)
    expect(rev()).toBe(1)
    db.setJobRating(jobId, 3) // same value: no change
    expect(rev()).toBe(1)
    db.setJobNote(jobId, 'why')
    expect(rev()).toBe(2)
    db.upsertJob(null, makeJob({ techStack: ['React'] }), false) // rated: significant fact changed
    expect(rev()).toBe(3)
    db.setJobStatus(jobId, 'applied') // application status is not a preference input
    db.setJobValidity(jobId, 'closed', null) // closed rated jobs still count as examples
    expect(rev()).toBe(3)
    expect(db.feedbackRevision('company')).toBe(0)
  })

  it('company revision changes with rating, note and facts of a rated company', () => {
    const id = db.companyIdFor('Acme', 'user')
    const rev = () => db.feedbackRevision('company')
    db.setCompanyFacts(id, { product: 'x' }) // unrated: not a preference input
    expect(rev()).toBe(0)
    db.setCompanyRating(id, 2)
    expect(rev()).toBe(1)
    db.setCompanyFacts(id, { product: 'y' })
    expect(rev()).toBe(2)
    db.setCompanyFacts(id, { product: 'y' }) // same value: no change
    expect(rev()).toBe(2)
    db.setCompanyNote(id, 'why')
    expect(rev()).toBe(3)
    db.setCompanyListStatus('Acme', 'excluded') // list status is not a preference input
    expect(rev()).toBe(3)
    expect(db.feedbackRevision('job')).toBe(0)
  })
})
