import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { demoJobVerifyAnswer } from '../src/main/job-verify/demo'
import { buildJobVerifyPrompt } from '../src/main/job-verify/prompt'
import { JobVerifyService } from '../src/main/job-verify/service'
import { parseJobVerifyOutput } from '../src/main/job-verify/validate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { restoreDropped } from '../src/main/search/dropped'
import type { RejectedCandidate } from '../src/shared/search/result'
import { makeJob } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-verify-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const URL = 'https://jobs.lever.co/tracewise/1'
const candidate: RejectedCandidate = {
  company: 'Tracewise',
  title: 'Senior Frontend Engineer',
  url: URL,
  summary: 'Tracing UI',
  locations: ['London, UK'],
  techStack: ['React'],
  reason: 'location',
  details: 'London office only'
}

/** A job added by hand from dropped jobs: unverified placeholders. */
function manualJob(): number {
  db.recordDropped(db.startRun('fake', null), [candidate])
  return restoreDropped(db, db.listDropped()[0].id)
}

/** A verified record of the same role; countries follow the default profile (Germany, Armenia). */
const verified = (over: Parameters<typeof makeJob>[0] = {}) =>
  JSON.stringify({
    finding: makeJob({
      company: 'Tracewise',
      companyWebsite: 'https://tracewise.example',
      title: 'Senior Frontend Engineer',
      url: 'https://jobs.lever.co/tracewise/1?canonical=1',
      techStack: ['React', 'TypeScript', 'WebGL'],
      ...over
    }),
    notes: ''
  })

function service(adapter: FakeResearchAdapter) {
  return new JobVerifyService({ db, adapter, canUse: async () => true })
}

describe('verifying a job added by hand', () => {
  it('checks the job at its own link with web search, against the profile, and fills its record', async () => {
    const id = manualJob()
    db.setJobRating(id, 5)
    db.setJobNote(id, 'Want this one')
    db.setJobStatus(id, 'applied')
    const adapter = new FakeResearchAdapter(() => verified())
    await service(adapter).verify(id)

    expect(adapter.sessions).toEqual([{ web: 'live' }])
    const prompt = adapter.prompts[0]
    expect(prompt).toContain(URL)
    expect(prompt).toContain('Countries (judge each separately): Germany, Armenia')
    expect(prompt).toContain('Do not search for other jobs')

    const job = db.getJob(id)!
    expect(job.addedManually).toBe(false)
    expect(job.url).toBe(URL) // the record keeps its identity
    expect(job.techStack).toEqual(['React', 'TypeScript', 'WebGL'])
    expect(job.finding.countryFits.map((c) => c.country)).toEqual(['Germany', 'Armenia'])
    expect(job.validity).toBe('open')
    expect(job.brief?.techStack).toContain('WebGL')
    // The user's own fields are kept.
    expect(job).toMatchObject({ rating: 5, note: 'Want this one', status: 'applied' })
    // An empty company website is filled, with the posting as its source.
    const company = db.getCompany(job.companyId!)!
    expect(company.website).toBe('https://tracewise.example')
    expect(company.facts.fieldSources.find((f) => f.field === 'website')?.origin).toBe('research')
    expect(db.listJobs()).toHaveLength(1)
  })

  it('keeps a company website that is already there', async () => {
    const id = manualJob()
    const companyId = db.getJob(id)!.companyId!
    db.setCompanyBasicInfo(companyId, { website: 'https://mine.example' })
    await service(new FakeResearchAdapter(() => verified())).verify(id)
    expect(db.getCompany(companyId)!.website).toBe('https://mine.example')
  })

  it('a validity the user set is replaced only by positive evidence', async () => {
    const id = manualJob()
    db.setJobValidity(id, 'closed', 'I know it is filled')
    const unconfirmed = makeJob().liveness
    await service(
      new FakeResearchAdapter(() =>
        verified({ liveness: { ...unconfirmed, status: 'unconfirmed', reason: 'Page blocked', evidence: [] } })
      )
    ).verify(id)
    expect(db.getJob(id)!.validity).toBe('closed')
  })

  it('asks for one repair when the country fits do not follow the profile, then saves', async () => {
    const id = manualJob()
    const wrong = verified({ countryFits: [makeJob().countryFits[0]] })
    const adapter = new FakeResearchAdapter((n) => (n === 0 ? wrong : verified()))
    await service(adapter).verify(id)
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('one entry per country, in this order: Germany, Armenia')
    expect(db.getJob(id)!.addedManually).toBe(false)
  })

  it('an invalid answer twice saves nothing; the job stays added by hand', async () => {
    const id = manualJob()
    await expect(service(new FakeResearchAdapter(() => 'nope')).verify(id)).rejects.toThrow(/E:schemaFailedTwice/)
    expect(db.getJob(id)!.addedManually).toBe(true)
    expect(db.getJob(id)!.finding.liveness.status).toBe('unconfirmed')
  })

  it('one at a time; cancel saves nothing', async () => {
    const id = manualJob()
    const s = service(new FakeResearchAdapter(() => verified(), 200))
    const run = s.verify(id)
    expect(s.verifying).toBe(id)
    await expect(s.verify(id)).rejects.toThrow(/E:verifyBusy/)
    s.cancel()
    await expect(run).rejects.toThrow(/E:cancelled/)
    expect(s.verifying).toBeNull()
    expect(db.getJob(id)!.addedManually).toBe(true)
  })

  it('needs at least one country in the profile', async () => {
    const id = manualJob()
    db.savePreferences({ ...db.getProfile().preferences, countries: [] })
    await expect(service(new FakeResearchAdapter(() => verified())).verify(id)).rejects.toThrow(/E:needCountry/)
  })

  it('the demo answer passes validation for the prompt it reads', () => {
    const prompt = buildJobVerifyPrompt(
      { resume: null, preferences: db.getProfile().preferences, criteria: db.getCriteria() },
      { url: URL, title: 'T', company: 'C', locations: [], summary: '' },
      { now: '2026-12-02T10:00:00.000Z', timezone: 'Asia/Yerevan', language: 'en' }
    )
    expect(parseJobVerifyOutput(demoJobVerifyAnswer(prompt), ['Germany', 'Armenia']).ok).toBe(true)
  })
})
