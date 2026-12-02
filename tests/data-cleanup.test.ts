import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { DataService, type Changed } from '../src/main/data/service'
import { liftCompanyExclusion, restoreDropped } from '../src/main/search/dropped'
import { EMPTY_CRITERIA } from '../src/shared/search/request'
import type { RejectedCandidate } from '../src/shared/search/result'
import { makeJob } from './fixtures'

let dir: string
let db: AppDb
let gate: AiGate
let events: Changed[]
let data: DataService
let resumeDir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-clean-'))
  db = new AppDb(join(dir, 'app.db'))
  gate = new AiGate()
  events = []
  resumeDir = join(dir, 'resume')
  mkdirSync(resumeDir)
  data = new DataService({ db, gate, resumeDir, broadcast: (e) => events.push(e) })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const count = (table: string) =>
  Number((db.client.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n)
const brokenRefs = () => db.client.prepare('PRAGMA foreign_key_check').all()

const dropped = (over: Partial<RejectedCandidate> = {}): RejectedCandidate => ({
  company: 'Blocked Co',
  title: 'Frontend Engineer',
  url: 'https://blocked.example/jobs/1',
  summary: 'Builds dashboards',
  locations: ['Berlin'],
  techStack: ['React'],
  reason: 'company_on_list',
  details: 'Company is on the list',
  ...over
})

/** A bit of everything: two companies (one rated, one blacklisted), two jobs (one rated, applied), a run, a dropped job, preferences, a schedule and a profile. */
function fill() {
  const runId = db.startRun('fake', null)
  const a = db.upsertJob(runId, makeJob({ company: 'Acme', url: 'https://acme.example/1', atsJobId: 'a1' }), false)
  const b = db.upsertJob(runId, makeJob({ company: 'Beta', url: 'https://beta.example/1', atsJobId: 'b1' }), false)
  db.setJobRating(a.jobId, 5)
  db.setJobNote(a.jobId, 'Great team')
  db.setJobStatus(b.jobId, 'applied')
  const acme = db.getJob(a.jobId)!.companyId!
  db.setCompanyRating(acme, 4)
  const blocked = db.addCompany('Blocked Co')
  db.setCompanyListStatusById(blocked, 'excluded', 'Not for me')
  db.finishRun(runId, { status: 'completed', notes: '', queries: [], rejected: [], rawOutput: '' })
  db.recordDropped(runId, [dropped()])
  db.addCustomPreference('company', 'Developer tools', 'more')
  db.createSchedule({
    kind: 'weekly',
    dates: [],
    weekdays: [1],
    time: '09:00',
    anchorDate: null,
    enabled: true,
    runIfRecent: false
  })
  db.setResume('cv.pdf', 'Senior Frontend Engineer')
  db.savePreferences({ countries: ['Germany'], minSalary: 90000, currency: 'EUR', wishes: 'Product teams' })
  writeFileSync(join(resumeDir, 'cv.pdf'), 'pdf')
  return { runId, jobA: a.jobId, jobB: b.jobId, acme, beta: db.getJob(b.jobId)!.companyId!, blocked }
}

describe('summary', () => {
  it('counts every part from the database', () => {
    fill()
    expect(data.summary()).toMatchObject({
      companies: { total: 3, blacklisted: 1, withFeedback: 1 },
      jobs: { total: 2, withFeedback: 1, salaryFacts: 2 },
      dropped: { total: 1 },
      history: { runs: 1 },
      preferences: { custom: 1 },
      schedules: { total: 1 },
      resume: { present: true, fileName: 'cv.pdf' },
      wishes: { set: true },
      rules: { set: true }
    })
  })
})

describe('clearing one part', () => {
  it('found jobs: with feedback, statuses, salary facts and run links; companies stay; status set from jobs is lifted', () => {
    const f = fill()
    expect(db.getCompany(f.beta)?.status).toBe('applied')
    restoreDropped(db, db.listDropped()[0].id)
    const jobRevision = db.feedbackRevision('job')
    data.clear('jobs')
    expect(count('jobs')).toBe(0)
    expect(count('run_jobs')).toBe(0)
    expect(count('salary_facts')).toBe(0)
    expect(count('companies')).toBe(3)
    expect(db.getCompany(f.beta)?.status).toBeNull()
    expect(db.getCompany(f.blocked)).toMatchObject({ status: 'excluded', reason: 'Not for me' })
    expect(db.getCompany(f.acme)?.rating).toBe(4)
    expect(db.feedbackRevision('job')).toBeGreaterThan(jobRevision)
    // The dropped job that had been added can be added again, without a copy.
    expect(db.listDropped()[0]).toMatchObject({ restoredJobId: null, restoredAt: null })
    restoreDropped(db, db.listDropped()[0].id)
    restoreDropped(db, db.listDropped()[0].id)
    expect(count('jobs')).toBe(1)
    expect(brokenRefs()).toEqual([])
    expect(events).toEqual(expect.arrayContaining(['jobs_changed', 'companies_changed', 'dropped_changed']))
  })

  it('companies: blacklist included; jobs keep the name, lose the link and are linked again by a search', () => {
    const f = fill()
    const revision = db.feedbackRevision('company')
    data.clear('companies')
    expect(count('companies')).toBe(0)
    expect(db.getJob(f.jobA)).toMatchObject({ company: 'Acme', companyId: null, rating: 5, note: 'Great team' })
    expect(count('salary_facts')).toBe(2) // job salary facts stay with the jobs
    expect(db.feedbackRevision('company')).toBeGreaterThan(revision)
    expect(brokenRefs()).toEqual([])
    db.upsertJob(null, makeJob({ company: 'Acme', url: 'https://acme.example/1', atsJobId: 'a1' }), false)
    expect(db.getJob(f.jobA)?.companyId).not.toBeNull()
  })

  it('dropped jobs, history, preferences and schedules each touch only their part', () => {
    const f = fill()
    data.clear('dropped')
    expect(count('dropped_jobs')).toBe(0)
    expect(count('jobs')).toBe(2)

    db.client.prepare('UPDATE schedules SET last_run_id = ?').run(f.runId)
    data.clear('history')
    expect(db.client.prepare('SELECT last_run_id AS r FROM schedules').get()).toEqual({ r: null })
    expect(count('search_runs')).toBe(0)
    expect(count('run_jobs')).toBe(0)
    expect(count('jobs')).toBe(2)
    expect(count('schedules')).toBe(1)
    expect(brokenRefs()).toEqual([])

    const before = db.preferenceSetRevision('company')
    data.clear('preferences')
    expect(count('custom_preferences')).toBe(0)
    expect(db.preferenceSetRevision('company')).toBeGreaterThan(before)
    expect(db.getCompany(f.acme)?.rating).toBe(4) // ratings stay

    data.clear('schedules')
    expect(count('schedules')).toBe(0)
    expect(count('jobs')).toBe(2)
  })

  it('resume (text and file copy), wishes and rules separately', () => {
    fill()
    db.saveCriteria({ ...EMPTY_CRITERIA, hard: { ...EMPTY_CRITERIA.hard, excludedDomains: ['adult'] } })
    data.clear('resume')
    expect(db.getResume()).toBeNull()
    expect(readdirSync(resumeDir)).toEqual([])
    expect(existsSync(resumeDir)).toBe(true)
    expect(db.getProfile().preferences.wishes).toBe('Product teams')

    data.clear('wishes')
    expect(db.getProfile().preferences).toEqual({ countries: [], minSalary: null, currency: 'EUR', wishes: '' })
    expect(db.getCriteria().hard.excludedDomains).toEqual(['adult'])

    data.clear('rules')
    expect(db.getCriteria()).toEqual(EMPTY_CRITERIA)
    expect(events.filter((e) => e === 'profile_changed')).toHaveLength(3)
  })

  it('one company or one job', () => {
    const f = fill()
    data.deleteJob(f.jobA)
    expect(db.getJob(f.jobA)).toBeNull()
    expect(db.getJob(f.jobB)).not.toBeNull()
    data.deleteCompany(f.blocked)
    expect(db.getCompany(f.blocked)).toBeNull()
    expect(db.getCompany(f.acme)).not.toBeNull()
    expect(() => data.deleteJob(9999)).toThrow(/E:notFound/)
    expect(() => data.deleteCompany(9999)).toThrow(/E:notFound/)
    expect(brokenRefs()).toEqual([])
  })
})

describe('erase all data', () => {
  it('empties every part and the profile; the app works from the empty state', () => {
    fill()
    data.clear('all')
    for (const t of [
      'companies',
      'jobs',
      'dropped_jobs',
      'search_runs',
      'schedules',
      'custom_preferences',
      'salary_facts'
    ])
      expect(count(t)).toBe(0)
    expect(db.getProfile()).toMatchObject({ resume: null, preferences: { countries: [], wishes: '' } })
    expect(db.getCriteria()).toEqual(EMPTY_CRITERIA)
    expect(readdirSync(resumeDir)).toEqual([])
    expect(brokenRefs()).toEqual([])
    // Works again from empty.
    db.upsertJob(null, makeJob(), false)
    expect(count('jobs')).toBe(1)
  })

  it('rolls back everything when a step fails', () => {
    fill()
    db.client.exec(`CREATE TRIGGER boom BEFORE DELETE ON schedules BEGIN SELECT RAISE(ABORT, 'boom'); END`)
    expect(() => data.clear('all')).toThrow(/schedules/)
    expect(count('jobs')).toBe(2)
    expect(count('companies')).toBe(3)
    expect(db.getResume()).not.toBeNull()
    expect(events).toEqual([])
  })
})

describe('refused while ChatGPT works with the data', () => {
  it('a running search blocks parts it uses; a chat reply blocks nothing', () => {
    fill()
    const release = gate.claim('search')
    expect(() => data.clear('jobs')).toThrow(/E:dataBusy/)
    expect(() => data.clear('all')).toThrow(/E:dataBusy/)
    expect(() => data.deleteCompany(1)).toThrow(/E:dataBusy/)
    expect(count('jobs')).toBe(2)
    release()
    const chat = gate.claim('chat')
    data.clear('dropped')
    chat()
    const fillRun = gate.claim('company_info')
    expect(() => data.clear('companies')).toThrow(/E:dataBusy/)
    data.clear('history') // not touched by a company fill
    fillRun()
  })
})

describe('returning dropped jobs', () => {
  it('lifts only the manual exclusion and returns the chosen jobs, once', () => {
    const runId = db.startRun('fake', null)
    const blocked = db.addCompany('Blocked Co')
    db.setCompanyListStatusById(blocked, 'excluded', 'Not for me')
    db.setCompanyRating(blocked, 2)
    db.recordDropped(runId, [
      dropped(),
      dropped({ url: 'https://blocked.example/jobs/2', title: 'Staff Engineer' }),
      dropped({ company: 'Other Co', url: 'https://other.example/1', reason: 'location' })
    ])
    const list = db.listDropped()
    expect(list.find((d) => d.company === 'Blocked Co')?.companyNow).toMatchObject({
      id: blocked,
      status: 'excluded',
      statusSource: 'manual'
    })
    const first = list.find((d) => d.url === 'https://blocked.example/jobs/1')!
    const other = list.find((d) => d.company === 'Other Co')!

    liftCompanyExclusion(db, blocked, [first.id, other.id])
    expect(db.getCompany(blocked)).toMatchObject({ status: null, rating: 2 })
    expect(db.listJobs().map((j) => j.url)).toEqual(['https://blocked.example/jobs/1']) // other company not touched
    expect(db.listDropped().find((d) => d.id === first.id)?.restoredJobId).not.toBeNull()
    // Repeating adds no copy; the company is no longer manually excluded.
    expect(() => liftCompanyExclusion(db, blocked, [first.id])).toThrow(/E:notManualExclusion/)
    restoreDropped(db, first.id)
    expect(db.listJobs()).toHaveLength(1)
    expect(db.listJobs()[0].validity).not.toBe('open')
  })

  it('a status that follows application statuses is not lifted here', () => {
    const { jobId } = db.upsertJob(null, makeJob({ company: 'Gamma' }), false)
    db.setJobStatus(jobId, 'rejected')
    const gamma = db.getJob(jobId)!.companyId!
    expect(db.getCompany(gamma)).toMatchObject({ status: 'rejected', statusSource: 'jobs' })
    expect(() => liftCompanyExclusion(db, gamma, [])).toThrow(/E:notManualExclusion/)
    expect(db.getCompany(gamma)?.status).toBe('rejected')
  })
})
