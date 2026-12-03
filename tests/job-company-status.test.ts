import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb, normalizeCompany, normalizeUrl } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import type { JobFinding } from '../src/shared/search/result'
import { makeJob, makeResult, NOW } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-status-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React') // plan 4.7: a search needs a saved resume
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const liveness = (status: JobFinding['liveness']['status']) => ({ status, reason: `search: ${status}`, evidence: [] })
const job = (n: number, over: Partial<JobFinding> = {}) =>
  makeJob({ company: 'Acme', url: `https://jobs.example.com/${n}`, atsJobId: `a${n}`, ...over })
const store = (n: number, over: Partial<JobFinding> = {}) => db.upsertJob(null, job(n, over), false).jobId
const company = () => db.getCompany(db.companyIdFor('Acme', 'search'))!
const validity = (id: number) => db.listJobs().find((j) => j.id === id)!

describe('job validity', () => {
  it('"not_found" is a validity value, set by hand', () => {
    const id = store(1)
    db.setJobValidity(id, 'not_found', 'Set by me')
    expect(validity(id)).toMatchObject({ validity: 'not_found', validitySource: 'user' })
  })

  it('a later search keeps a hand-set validity unless the posting gives positive evidence', () => {
    const id = store(1)
    db.setJobValidity(id, 'closed', 'Set by me')
    store(1, { liveness: liveness('unconfirmed') }) // page could not be checked: says nothing
    expect(validity(id)).toMatchObject({ validity: 'closed', validitySource: 'user', validityReason: 'Set by me' })
    store(1, { liveness: liveness('open_confirmed') }) // positive evidence: reopened
    expect(validity(id)).toMatchObject({ validity: 'open', validitySource: 'search' })
  })

  it('a validity set by a search is replaced by the next search as before', () => {
    const id = store(1, { liveness: liveness('open_confirmed') })
    store(1, { liveness: liveness('unconfirmed') })
    expect(validity(id)).toMatchObject({ validity: 'unconfirmed', validitySource: 'search' })
  })

  it('a hand-set validity yields to a confirmed closing too', () => {
    const id = store(1)
    db.setJobValidity(id, 'open', 'Set by me')
    store(1, { liveness: liveness('closed') })
    expect(validity(id)).toMatchObject({ validity: 'closed', validitySource: 'search' })
  })

  it('non-existent jobs are not examples for the job profile; closed ones still are', () => {
    const a = store(1)
    const b = store(2)
    db.setJobRating(a, 5)
    db.setJobRating(b, 4)
    db.setJobValidity(b, 'closed', null)
    expect(db.preferenceInputCount('job')).toBe(2)
    const rev = db.feedbackRevision('job')
    db.setJobValidity(a, 'not_found', null)
    expect(db.feedbackRevision('job')).toBe(rev + 1) // inputs changed: the profile is outdated
    expect(db.preferenceInputCount('job')).toBe(1)
    expect(db.preferenceInputs('job').records.map((r) => r.id)).toEqual([b])
    db.setJobValidity(b, 'wrong_location', null) // not about existence: no change
    expect(db.feedbackRevision('job')).toBe(rev + 1)
  })

  it('marking an unrated job non-existent does not touch the job profile', () => {
    const id = store(1)
    const rev = db.feedbackRevision('job')
    db.setJobValidity(id, 'not_found', null)
    expect(db.feedbackRevision('job')).toBe(rev)
  })
})

describe('company status from its jobs', () => {
  it('any interview → interview; otherwise any application → applied', () => {
    const a = store(1)
    const b = store(2)
    expect(db.setJobStatus(a, 'applied')).toEqual({ companyChanged: true })
    expect(company()).toMatchObject({ status: 'applied', statusSource: 'jobs' })
    db.setJobStatus(b, 'interview')
    expect(company()).toMatchObject({ status: 'interview', statusSource: 'jobs' })
    db.setJobStatus(b, 'rejected')
    expect(company()).toMatchObject({ status: 'applied', statusSource: 'jobs' })
  })

  it('all jobs rejected → rejected, which is the blacklist', () => {
    const a = store(1)
    const b = store(2)
    db.setJobStatus(a, 'rejected')
    expect(company().status).toBe('known') // one job still open
    db.setJobStatus(b, 'rejected')
    expect(company()).toMatchObject({ status: 'rejected', statusSource: 'jobs' })
    expect(db.companyStatus('Acme')).toBe('rejected')
    expect(db.listCompanies()).toEqual([{ name: 'Acme', status: 'rejected' }])
  })

  it('a status set by the rule is removed when the rule no longer applies', () => {
    const a = store(1)
    db.setJobStatus(a, 'applied')
    expect(db.setJobStatus(a, null)).toEqual({ companyChanged: true })
    expect(company()).toMatchObject({ status: 'known', statusSource: null })
  })

  it('a rejection for one role never hides an interview or an application for another', () => {
    const a = store(1)
    const b = store(2)
    const c = store(3)
    db.setJobStatus(a, 'interview')
    db.setJobStatus(b, 'rejected')
    db.setJobStatus(c, 'rejected')
    expect(company()).toMatchObject({ status: 'interview', statusSource: 'jobs' })
    db.setJobStatus(a, 'applied')
    expect(company()).toMatchObject({ status: 'applied', statusSource: 'jobs' })
    db.setJobStatus(a, 'rejected')
    expect(company()).toMatchObject({ status: 'rejected', statusSource: 'jobs' })
  })

  it('a status set by hand stays when the rule gives nothing, and yields to a newer job status', () => {
    const a = store(1)
    const id = company().id
    db.setCompanyListStatusById(id, 'known')
    expect(db.setJobStatus(a, 'not_suitable')).toEqual({ companyChanged: false })
    expect(company()).toMatchObject({ status: 'known', statusSource: 'manual' })
    db.setJobStatus(a, 'applied')
    expect(company()).toMatchObject({ status: 'applied', statusSource: 'jobs' })
    db.setCompanyListStatusById(id, 'interview')
    expect(company()).toMatchObject({ status: 'interview', statusSource: 'manual' })
  })

  it('a hand-set status equal to the rule stays set by hand', () => {
    const a = store(1)
    db.setCompanyListStatusById(company().id, 'rejected')
    expect(db.setJobStatus(a, 'rejected')).toEqual({ companyChanged: false })
    expect(company()).toMatchObject({ status: 'rejected', statusSource: 'manual' })
  })

  it('"excluded" is never changed by the rule', () => {
    const a = store(1)
    db.setCompanyListStatusById(company().id, 'excluded')
    expect(db.setJobStatus(a, 'interview')).toEqual({ companyChanged: false })
    expect(company()).toMatchObject({ status: 'excluded', statusSource: 'manual' })
    db.setJobStatus(a, 'rejected')
    db.setJobStatus(a, null)
    expect(company()).toMatchObject({ status: 'excluded', statusSource: 'manual' })
  })

  it('a company rejected by its jobs is dropped from the next search', async () => {
    db.setJobStatus(store(1), 'rejected')
    const run = await new SearchService({
      db,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult([job(3)]))),
      model: () => null,
      canUse: async () => true
    }).run(() => {})
    expect(run.jobs).toHaveLength(0)
    expect(run.rejected[0]).toMatchObject({ company: 'Acme', reason: 'company_on_list' })
  })
})

describe('migration of existing statuses', () => {
  it('existing list statuses become "manual"; validity already set in the app becomes "user"', () => {
    db.close()
    rmSync(join(dir, 'app.db'))
    const v8 = new AppDb(join(dir, 'app.db'), { migrateTo: 8 })
    v8.client.exec(
      `INSERT INTO companies (id, name, normalized_name, status, reason, origin, created_at, updated_at)
       VALUES (1, 'Langfuse', 'langfuse', 'rejected', 'Rejected', 'legacy_list', '${NOW}', '${NOW}'),
              (2, 'Nova', 'nova', NULL, '', 'search', '${NOW}', '${NOW}')`
    )
    const insert = v8.client.prepare(
      `INSERT INTO jobs (id, company, title, url, normalized_url, tech_stack_json, finding_json, first_seen_at, last_seen_at, company_id, validity, validity_reason)
       VALUES (?, 'Nova', 'FE', ?, ?, '[]', ?, '${NOW}', '${NOW}', 2, ?, ?)`
    )
    const f = makeJob({ company: 'Nova' })
    insert.run(1, 'https://nova.dev/1', normalizeUrl('https://nova.dev/1'), JSON.stringify(f), 'closed', 'Указано мной')
    insert.run(2, 'https://nova.dev/2', normalizeUrl('https://nova.dev/2'), JSON.stringify(f), 'open', 'Listed on ATS')
    v8.close()

    db = new AppDb(join(dir, 'app.db'))
    expect(db.getCompany(1)).toMatchObject({ status: 'rejected', statusSource: 'manual', legacyReason: 'Rejected' })
    expect(db.getCompany(2)).toMatchObject({ status: 'known', statusSource: null })
    const jobs = new Map(db.listJobs().map((j) => [j.id, j]))
    expect(jobs.get(1)).toMatchObject({ validity: 'closed', validitySource: 'user' })
    expect(jobs.get(2)).toMatchObject({ validity: 'open', validitySource: 'search' })
    expect(normalizeCompany('Langfuse')).toBe('langfuse')
  })
})

describe('plan 3.10: five statuses', () => {
  it('migrates old statuses: empty and known → Known, needs_clarification → Known + ambiguous name; the rest keep meaning', () => {
    db.close()
    rmSync(join(dir, 'app.db'))
    const v8 = new AppDb(join(dir, 'app.db'), { migrateTo: 8 })
    v8.client.exec(
      `INSERT INTO companies (id, name, normalized_name, status, reason, origin, created_at, updated_at, rating, note)
       VALUES (1, 'Nova', 'nova', NULL, '', 'search', '${NOW}', '${NOW}', 3, 'nice'),
              (2, 'Peec AI', 'peec ai', 'known', 'From my list', 'legacy_list', '${NOW}', '${NOW}', NULL, NULL),
              (3, 'Peak AI', 'peak ai', 'needs_clarification', 'Do not merge with Peec AI', 'legacy_list', '${NOW}', '${NOW}', NULL, NULL),
              (4, 'Langfuse', 'langfuse', 'rejected', 'Rejected', 'legacy_list', '${NOW}', '${NOW}', NULL, NULL),
              (5, 'Grafana', 'grafana', 'excluded', 'Not for me', 'legacy_list', '${NOW}', '${NOW}', 1, NULL)`
    )
    v8.client
      .prepare(
        `INSERT INTO jobs (id, company, title, url, normalized_url, tech_stack_json, finding_json, first_seen_at, last_seen_at, company_id)
         VALUES (1, 'Nova', 'FE', 'https://nova.dev/1', ?, '[]', ?, '${NOW}', '${NOW}', 1)`
      )
      .run(normalizeUrl('https://nova.dev/1'), JSON.stringify(makeJob({ company: 'Nova' })))
    v8.close()

    db = new AppDb(join(dir, 'app.db'))
    expect(db.getCompany(1)).toMatchObject({
      status: 'known',
      statusSource: null,
      rating: 3,
      note: 'nice',
      jobCount: 1
    })
    expect(db.getCompany(2)).toMatchObject({ status: 'known', statusSource: 'manual', legacyReason: 'From my list' })
    expect(db.getCompany(3)).toMatchObject({
      status: 'known',
      statusSource: null,
      nameAmbiguous: true,
      legacyReason: 'Do not merge with Peec AI'
    })
    expect(db.getCompany(4)).toMatchObject({ status: 'rejected', statusSource: 'manual' })
    expect(db.getCompany(5)).toMatchObject({ status: 'excluded', statusSource: 'manual', rating: 1 })
    expect(db.listJobs()[0].companyId).toBe(1)
    // Old reasons are history only: never sent to searches.
    expect(db.listCompanies()).toEqual([
      { name: 'Grafana', status: 'excluded' },
      { name: 'Langfuse', status: 'rejected' },
      { name: 'Nova', status: 'known' },
      { name: 'Peak AI', status: 'known', ambiguousName: true },
      { name: 'Peec AI', status: 'known' }
    ])
    expect(() => db.client.exec(`UPDATE companies SET status = NULL WHERE id = 1`)).toThrow()
    expect(() => db.client.exec(`UPDATE companies SET status = 'needs_clarification' WHERE id = 1`)).toThrow()
  })

  it('the ambiguous-name mark is separate from the status and goes into the prompt without reasons', () => {
    const id = db.addCompany('Peak AI')
    db.setCompanyListStatusById(id, 'applied')
    db.setCompanyNameAmbiguous(id, true)
    expect(db.getCompany(id)).toMatchObject({ status: 'applied', nameAmbiguous: true })
    const prompt = new SearchService({
      db,
      adapter: new FakeResearchAdapter(() => '{}'),
      model: () => null,
      canUse: async () => true
    }).buildPrompt()
    expect(prompt).toContain('"ambiguousName": true')
    expect(prompt).not.toContain('needs_clarification')
    expect(prompt).not.toContain('"reason"')
    db.setCompanyNameAmbiguous(id, false)
    expect(db.getCompany(id)).toMatchObject({ status: 'applied', nameAmbiguous: false })
  })
})
