import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb, normalizeUrl } from '../src/main/db'
import { cleanResumeText } from '../src/main/resume'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-db-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React') // plan 4.7: a search needs a saved resume
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function service(adapter: FakeResearchAdapter, canUse = true, now?: () => Date) {
  return new SearchService({ db, adapter, model: () => null, canUse: async () => canUse, now })
}

describe('normalizeUrl', () => {
  it('drops tracking params, hash, www and trailing slash', () => {
    expect(normalizeUrl('https://WWW.Example.com/jobs/1/?utm_source=x&gh_src=y&id=5#apply')).toBe(
      'https://example.com/jobs/1?id=5'
    )
  })
})

describe('AppDb', () => {
  it('seeds the profile only; companies are never seeded, and a lifted status stays lifted', () => {
    expect(db.getProfile().preferences).toMatchObject({ countries: ['DE', 'AM'], currency: 'EUR' })
    expect(db.listCompanies()).toEqual([])
    expect(db.companyStatus('Langfuse')).toBeNull()
    db.setCompanyListStatus('Langfuse', 'rejected')
    expect(db.companyStatus('Langfuse GmbH')).toBe('rejected')
    db.setCompanyListStatus('Langfuse', 'known')
    db.close()
    db = new AppDb(join(dir, 'app.db'))
    expect(db.listCompanies()).toEqual([{ name: 'Langfuse', status: 'known' }])
    expect(db.companyStatus('Langfuse')).toBe('known')
  })

  it('saves preferences and validates the currency', () => {
    // Plan 7.5: the job geography is stored as country codes; names in either language become the same code.
    db.savePreferences({
      countries: [' Germany ', 'Германия', 'NL'],
      minSalary: 95000,
      currency: 'USD',
      wishes: 'x'
    })
    expect(db.getProfile().preferences).toEqual({
      countries: ['DE', 'NL'],
      minSalary: 95000,
      currency: 'USD',
      wishes: 'x'
    })
    expect(() => db.savePreferences({ countries: [], minSalary: null, currency: 'XYZ' as never, wishes: '' })).toThrow()
  })

  it('reads geography saved before the country picker: clear names become codes, unclear ones are kept', () => {
    db.client
      .prepare('UPDATE profile SET countries_json = ? WHERE id = 1')
      .run(JSON.stringify(['Germany', 'Армения', 'Korea', 'Remote Europe', 'germany']))
    expect(db.getProfile().preferences.countries).toEqual(['DE', 'AM', 'Korea', 'Remote Europe'])
  })

  it('stores the resume text, lets the user edit it, and a new upload replaces the edits', () => {
    db.setResume('cv.pdf', 'A'.repeat(1000))
    expect(db.getProfile().resume).toMatchObject({ fileName: 'cv.pdf', editedAt: null, text: 'A'.repeat(1000) })
    expect(db.getResume()).toEqual({ fileName: 'cv.pdf', edited: false, text: 'A'.repeat(1000) })

    db.saveResumeText('  Senior Frontend Engineer\r\nReact, Angular  ')
    expect(db.getProfile().resume).toMatchObject({
      fileName: 'cv.pdf',
      text: 'Senior Frontend Engineer\nReact, Angular'
    })
    expect(db.getProfile().resume?.editedAt).not.toBeNull()
    expect(db.getResume()?.edited).toBe(true)

    expect(() => db.saveResumeText('   ')).toThrow(/E:resumeEmpty/)
    expect(() => db.saveResumeText('x'.repeat(60_001))).toThrow(/E:resumeTooLong/)

    db.setResume('cv2.pdf', 'B'.repeat(100)) // new upload: edits are replaced
    expect(db.getResume()).toEqual({ fileName: 'cv2.pdf', edited: false, text: 'B'.repeat(100) })
    db.clearResume()
    expect(db.getProfile().resume).toBeNull()
  })

  it('accepts a resume typed without a file', () => {
    db.clearResume()
    db.saveResumeText('Typed resume text')
    expect(db.getResume()).toEqual({ fileName: null, edited: true, text: 'Typed resume text' })
  })

  it('deduplicates by ATS ID and by normalized URL, keeping the user status', () => {
    const run1 = db.startRun('fake', null)
    const first = db.upsertJob(run1, makeJob(), true)
    expect(first.change).toBe('new')
    db.setJobStatus(first.jobId, 'applied')

    const run2 = db.startRun('fake', null)
    // Same ATS ID, different URL (tracking params) → same job.
    expect(db.upsertJob(run2, makeJob({ url: 'https://jobs.ashbyhq.com/example/123?utm_source=li' }), true)).toEqual({
      jobId: first.jobId,
      change: 'seen',
      // Seen again with the same content: not an update (Stage 6).
      updates: []
    })
    // No ATS ID, same normalized URL → same job.
    expect(
      db.upsertJob(run2, makeJob({ atsJobId: null, url: 'https://jobs.ashbyhq.com/example/123/' }), true).jobId
    ).toBe(first.jobId)
    // Different role → new job.
    expect(
      db.upsertJob(run2, makeJob({ atsJobId: '999', url: 'https://jobs.ashbyhq.com/example/999' }), true).change
    ).toBe('new')

    const jobs = db.listJobs()
    expect(jobs).toHaveLength(2)
    expect(jobs.find((j) => j.id === first.jobId)?.status).toBe('applied')
    expect(db.seenJobs()).toHaveLength(2)
  })

  it('rejects unknown job statuses', () => {
    const run = db.startRun('fake', null)
    const { jobId } = db.upsertJob(run, makeJob(), true)
    expect(() => db.setJobStatus(jobId, 'offer' as never)).toThrow()
    db.setJobStatus(jobId, 'interview')
    db.setJobStatus(jobId, null)
    expect(db.listJobs()[0].status).toBeNull()
  })

  it('marks runs left running after a crash as interrupted', () => {
    db.startRun('codex', null)
    expect(db.markInterruptedRuns()).toBe(1)
    expect(db.lastRun()?.status).toBe('interrupted')
  })
})

describe('SearchService (fake adapter, no Codex)', () => {
  it('requires a saved resume (wishes alone are not enough) and at least one country', async () => {
    db.clearResume()
    db.savePreferences({ countries: ['Germany'], minSalary: null, currency: 'EUR', wishes: 'frontend' })
    await expect(service(new FakeResearchAdapter()).run(() => {})).rejects.toThrow(/E:needResume$/)
    db.setResume('cv.txt', 'Senior Frontend Engineer with React')
    db.savePreferences({ countries: [], minSalary: null, currency: 'EUR', wishes: 'frontend' })
    await expect(service(new FakeResearchAdapter()).run(() => {})).rejects.toThrow(/E:needCountry/)
  })

  it('stores valid results and reports new vs seen on the next run', async () => {
    db.setResume('cv.txt', 'Senior Frontend Engineer with React')
    const adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult()))
    const s = service(adapter)
    const first = await s.run(() => {})
    expect(first.status).toBe('completed')
    expect(first.jobs.map((j) => j.change)).toEqual(['new'])
    expect(adapter.prompts[0]).toContain('Senior Frontend Engineer with React')

    // Manual searches are not limited: a second one can start right away.
    const second = await s.run(() => {})
    expect(second.jobs.map((j) => j.change)).toEqual(['seen'])
    expect(adapter.prompts[1]).toContain('https://jobs.ashbyhq.com/example/123') // seen jobs go into the prompt
    expect(db.listJobs()).toHaveLength(1)
  })

  it('drops jobs from rejected/excluded companies even if the model returns them', async () => {
    db.setCompanyListStatus('Langfuse', 'rejected')
    const result = makeResult([
      makeJob({ company: 'Langfuse', atsJobId: 'lf', url: 'https://jobs.ashbyhq.com/langfuse/1' }),
      makeJob()
    ])
    const run = await service(new FakeResearchAdapter(() => JSON.stringify(result))).run(() => {})
    expect(run.jobs).toHaveLength(1)
    expect(run.rejected).toContainEqual(expect.objectContaining({ company: 'Langfuse', reason: 'company_on_list' }))
  })

  it('repairs an invalid answer once', async () => {
    const adapter = new FakeResearchAdapter((attempt) =>
      attempt === 0 ? '{"jobs": "oops"}' : JSON.stringify(makeResult())
    )
    const run = await service(adapter).run(() => {})
    expect(run.status).toBe('completed')
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('did not match the required JSON schema')
  })

  it('fails after a second invalid answer, keeps the raw output, stores nothing, does not retry more', async () => {
    const adapter = new FakeResearchAdapter(() => 'still not json')
    const run = await service(adapter).run(() => {})
    expect(run.status).toBe('failed')
    expect(run.error).toMatch(/E:schemaFailedTwice/)
    expect(adapter.prompts).toHaveLength(2)
    expect(db.listJobs()).toHaveLength(0)
  })

  it('maps a usage-limit error and allows a new run afterwards', async () => {
    const s = service(
      new FakeResearchAdapter(() => {
        throw new Error("You've hit your usage limit")
      })
    )
    const run = await s.run(() => {})
    expect(run.status).toBe('failed')
    expect(run.error).toMatch(/E:usageLimit\|You've hit your usage limit/)
    expect(s.running).toBe(false)
  })

  it('runs one search at a time and can be cancelled', async () => {
    const s = service(new FakeResearchAdapter(undefined, 5_000))
    const first = s.run(() => {})
    await expect(s.run(() => {})).rejects.toThrow(/E:searchBusy/)
    s.cancel()
    expect((await first).status).toBe('cancelled')
  })

  it('needs sign-in for the real Codex adapter', async () => {
    const codexLike = Object.assign(new FakeResearchAdapter(), { name: 'codex' as const })
    await expect(service(codexLike, false).run(() => {})).rejects.toThrow(/E:signInFirst/)
  })
})

describe('cleanResumeText', () => {
  it('collapses whitespace and blank lines', () => {
    expect(cleanResumeText('  Name \r\n\r\n\r\n\r\nReact   TS \t ')).toBe('Name\n\nReact TS')
  })
})
