import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { DEMO_ASHBY_ID, demoAshbyFetch, demoJobImportAnswer, demoJobImportResponder } from '../src/main/job-import/demo'
import { JobImportService } from '../src/main/job-import/service'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { checkJobUrl, jobImportJsonSchema, jobListTab } from '../src/shared/search/job-import'
import type { JobFinding } from '../src/shared/search/result'
import { makeJob } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-import-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer. React, TypeScript.')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** The link the user gives; the fixture's evidence quotes this page. */
const GIVEN = 'https://jobs.example.com/1'
const OFFICIAL = 'https://jobs.ashbyhq.com/example/123'

const answer = (over: Record<string, unknown> = {}, finding: Partial<JobFinding> | null = {}) =>
  JSON.stringify({
    outcome: 'job',
    reason: 'One posting',
    pagesRead: [GIVEN, OFFICIAL],
    finding: finding === null ? null : makeJob(finding),
    notes: '',
    ...over
  })

const CHOICE = { provider: 'openai' as const, model: 'gpt-x', effort: 'high' }

function service(adapter: FakeResearchAdapter, gate?: AiGate) {
  return new JobImportService({ db, adapter, gate, canUse: async () => true })
}

describe('the job link', () => {
  it('accepts only a full http(s) URL', () => {
    expect(checkJobUrl('  https://jobs.example.com/1 ')).toEqual({ ok: true, url: 'https://jobs.example.com/1' })
    expect(checkJobUrl('http://boards.greenhouse.io/x/jobs/1').ok).toBe(true)
    expect(checkJobUrl('')).toEqual({ ok: false, problem: 'empty' })
    expect(checkJobUrl('   ')).toEqual({ ok: false, problem: 'empty' })
    expect(checkJobUrl('Senior Frontend Engineer at Example')).toEqual({ ok: false, problem: 'notUrl' })
    expect(checkJobUrl('jobs.example.com/1')).toEqual({ ok: false, problem: 'notUrl' })
    expect(checkJobUrl('ftp://jobs.example.com/1')).toEqual({ ok: false, problem: 'scheme' })
    expect(checkJobUrl('javascript:alert(1)')).toEqual({ ok: false, problem: 'scheme' })
    expect(checkJobUrl('https://localhost/job')).toEqual({ ok: false, problem: 'notUrl' })
    expect(checkJobUrl(`https://x.com/${'a'.repeat(2100)}`)).toEqual({ ok: false, problem: 'tooLong' })
  })

  it('is checked again in main: a bad link never starts a session or saves anything', async () => {
    const adapter = new FakeResearchAdapter(() => answer())
    const s = service(adapter)
    for (const bad of ['', 'some text', 'mailto:a@b.c', 42])
      await expect(s.add(bad, CHOICE)).rejects.toThrow(/E:badJobUrl/)
    expect(() => s.check('not a link')).toThrow(/E:badJobUrl/)
    expect(adapter.sessions).toEqual([])
    expect(db.listJobs()).toEqual([])
  })

  it('has a strict schema with a nullable finding', () => {
    const schema = jobImportJsonSchema() as { required: string[]; additionalProperties: boolean }
    expect(schema.required).toEqual(['outcome', 'reason', 'pagesRead', 'finding', 'notes'])
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('checking before the dialog runs anything', () => {
  it('names a stored job with the same link and what the profile lacks, without a model call', () => {
    const empty = service(new FakeResearchAdapter())
    expect(empty.check(GIVEN)).toEqual({ url: GIVEN, existing: null, missing: [], officialRoute: null })
    const { jobId } = db.saveImportedJob(
      makeJob(),
      {
        sourceUrl: GIVEN,
        officialUrl: OFFICIAL,
        pagesRead: [],
        provider: 'openai',
        model: null,
        effort: null,
        importedAt: '2026-12-06T10:00:00.000Z'
      },
      false
    )
    // Both the given link and the official page point to it.
    expect(empty.check(GIVEN).existing).toMatchObject({ id: jobId, tab: 'found' })
    expect(empty.check(`${OFFICIAL}/`).existing).toMatchObject({ id: jobId })
    db.clearResume()
    db.savePreferences({ ...db.getProfile().preferences, countries: [] })
    expect(empty.check(GIVEN).missing).toEqual(['resume', 'countries'])
  })

  it('refuses to run without a resume or a country', async () => {
    const adapter = new FakeResearchAdapter(() => answer())
    db.clearResume()
    await expect(service(adapter).add(GIVEN, CHOICE)).rejects.toThrow(/E:needResume/)
    db.setResume('cv.txt', 'React')
    db.savePreferences({ ...db.getProfile().preferences, countries: [] })
    await expect(service(adapter).add(GIVEN, CHOICE)).rejects.toThrow(/E:needCountry/)
    expect(adapter.sessions).toEqual([])
  })
})

describe('adding one job by URL', () => {
  it('checks only this link with the chosen account and model, and saves the job with its origin and assessment', async () => {
    const adapter = new FakeResearchAdapter(() => answer())
    const result = await service(adapter).add(GIVEN, CHOICE)

    expect(adapter.sessions).toEqual([{ web: 'live', model: 'gpt-x', effort: 'high', provider: 'openai' }])
    const prompt = adapter.prompts[0]
    expect(prompt).toContain(`<<<URL\n${GIVEN}\nURL>>>`)
    expect(prompt).toContain('Do not search for other jobs')
    expect(prompt).toContain('Never replace it with a similar role')
    expect(prompt).toContain('Countries (judge each separately): Germany, Armenia')
    expect(prompt).not.toContain('# Company list')
    expect(prompt).not.toContain('# Roles already stored')

    expect(result).toMatchObject({ status: 'added', tab: 'found', title: 'Senior Frontend Engineer' })
    const job = db.getJob(result.status === 'added' ? result.jobId : -1)!
    expect(job.url).toBe(OFFICIAL)
    expect(job.addedManually).toBe(false)
    expect(job.importOrigin).toMatchObject({
      sourceUrl: GIVEN,
      officialUrl: OFFICIAL,
      pagesRead: [GIVEN, OFFICIAL],
      provider: 'openai',
      model: 'gpt-x',
      effort: 'high'
    })
    expect(job.assessment).toMatchObject({ interest: 'high', confirmation: 'confirmed', runId: null })
    expect(job.brief).not.toBeNull()
    expect(job.companyId).not.toBeNull()
    expect(db.listJobs()).toHaveLength(1)
  })

  it('sends the switched-on preferences and interest areas, and resolves what the assessment cites', async () => {
    db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    const adapter = new FakeResearchAdapter(() =>
      answer(
        {},
        {
          assessment: { ...makeJob().assessment, preferences: [{ id: 'A1', effect: 'supports', reason: 'Tracing UI' }] }
        }
      )
    )
    const result = await service(adapter).add(GIVEN, CHOICE)
    expect(adapter.prompts[0]).toContain('# Interest areas')
    const job = db.getJob(result.status === 'added' ? result.jobId : -1)!
    expect(job.assessment?.preferences).toMatchObject([{ id: 'A1', kind: 'area', text: 'Developer tools' }])
    // No direction for one job: the assessment says so.
    expect(adapter.prompts[0]).toContain('"direction" is "not_applicable"')
  })

  it('adds nothing for a page that is not one posting, or that could not be read', async () => {
    for (const outcome of ['not_a_job', 'unavailable'] as const) {
      const adapter = new FakeResearchAdapter(() => answer({ outcome, reason: 'A list of 40 jobs' }, null))
      const result = await service(adapter).add(GIVEN, CHOICE)
      expect(result).toEqual({ status: outcome, reason: 'A list of 40 jobs', notes: '', source: null })
    }
    expect(db.listJobs()).toEqual([])
    expect(db.listCompanyRecords()).toEqual([])
  })

  it('never saves a posting without proof it was read; one repair is asked first', async () => {
    // Evidence quotes a page that is neither the given link nor the official page.
    const elsewhere = { url: 'https://blog.example.org/post', quote: 'x', checkedAt: '2026-12-06T10:00:00.000Z' }
    const unproven = answer(
      {},
      {
        liveness: { status: 'open_confirmed', reason: 'r', evidence: [elsewhere] },
        countryFits: makeJob().countryFits.map((c) => ({ ...c, evidence: [] })),
        frontendShare: { level: 'dominant', frameworks: [], evidence: [] },
        productFit: { domain: 'd', userScenario: null, evidence: [] }
      }
    )
    const adapter = new FakeResearchAdapter(() => unproven)
    await expect(service(adapter).add(GIVEN, CHOICE)).rejects.toThrow(/E:importUnconfirmed/)
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('quote the posting itself')
    expect(db.listJobs()).toEqual([])
  })

  it('repairs an invalid answer once, then fails without saving', async () => {
    const adapter = new FakeResearchAdapter(() => '{"outcome":"job"}')
    await expect(service(adapter).add(GIVEN, CHOICE)).rejects.toThrow(/E:schemaFailedTwice/)
    expect(adapter.prompts).toHaveLength(2)
    // A finding with a non-job outcome, or countries out of order, is not accepted either.
    const second = new FakeResearchAdapter((n) =>
      n === 0 ? answer({ outcome: 'not_a_job' }) : answer({}, { countryFits: [...makeJob().countryFits].reverse() })
    )
    await expect(service(second).add(GIVEN, CHOICE)).rejects.toThrow(/E:schemaFailedTwice/)
    expect(db.listJobs()).toEqual([])
  })

  it('reports a broken hard rule, a blacklisted company and a closed posting without hiding or changing anything', async () => {
    const companyId = db.addCompany('Example GmbH (DEMO)')
    db.setCompanyListStatusById(companyId, 'excluded')
    const adapter = new FakeResearchAdapter(() =>
      answer(
        {},
        {
          liveness: {
            status: 'closed',
            reason: 'No longer accepting applications',
            evidence: [{ url: GIVEN, quote: 'Closed', checkedAt: '2026-12-06T10:00:00.000Z' }]
          },
          assessment: {
            ...makeJob().assessment,
            hardRules: [{ rule: 'Target roles', status: 'violated', reason: 'Backend role' }]
          }
        }
      )
    )
    const result = await service(adapter).add(GIVEN, CHOICE)
    if (result.status !== 'added') throw new Error('not added')
    expect(result.tab).toBe('closed')
    expect(result.issues.map((i) => i.kind)).toEqual(['rule_violated', 'blacklisted', 'closed'])
    expect(result.issues[0].detail).toBe('Target roles: Backend role')
    expect(result.issues[1].detail).toBe('excluded')
    const job = db.getJob(result.jobId)!
    expect(job.assessment?.constraintsFit).toBe('violates')
    expect(job.finding.companyAlreadyKnown).toBe(true)
    expect(jobListTab(job)).toBe('closed')
    // The blacklist is the user's: adding a job never changes it.
    expect(db.getCompany(companyId)?.status).toBe('excluded')
  })

  it('updates the same job instead of a copy, keeping the user feedback', async () => {
    const first = await service(new FakeResearchAdapter(() => answer())).add(GIVEN, CHOICE)
    if (first.status !== 'added') throw new Error('not added')
    db.setJobRating(first.jobId, 5)
    db.setJobNote(first.jobId, 'Want this one')
    db.setJobStatus(first.jobId, 'applied')

    // Same link again, the model now reports a different title and no ATS id but the same official page.
    const again = await service(
      new FakeResearchAdapter(() => answer({}, { title: 'Staff Frontend Engineer', atsJobId: null }))
    ).add(GIVEN, { provider: 'claude', model: 'opus', effort: null })
    expect(again).toMatchObject({ status: 'updated', jobId: first.jobId })
    expect(db.listJobs()).toHaveLength(1)
    const job = db.getJob(first.jobId)!
    expect(job).toMatchObject({ title: 'Staff Frontend Engineer', rating: 5, note: 'Want this one', status: 'applied' })
    expect(job.appliedAt).not.toBeNull()
    expect(job.importOrigin).toMatchObject({ provider: 'claude', model: 'opus' })
  })

  it('finds a job stored by its given link even when the official page is now another URL', async () => {
    const first = await service(new FakeResearchAdapter(() => answer())).add(GIVEN, CHOICE)
    if (first.status !== 'added') throw new Error('not added')
    const moved = await service(
      new FakeResearchAdapter(() => answer({}, { url: 'https://jobs.ashbyhq.com/example/999', atsJobId: '999' }))
    ).add(`${GIVEN}?utm_source=x`, CHOICE)
    expect(moved).toMatchObject({ status: 'updated', jobId: first.jobId })
    expect(db.listJobs()).toHaveLength(1)
    // The record keeps its identity; the new official page is in the origin.
    expect(db.getJob(first.jobId)!.url).toBe(OFFICIAL)
    expect(db.getJob(first.jobId)!.importOrigin?.officialUrl).toBe('https://jobs.ashbyhq.com/example/999')
  })

  it('updates a job a search found earlier (same ATS id), and it stays one job', async () => {
    db.upsertJob(null, makeJob(), false)
    const result = await service(new FakeResearchAdapter(() => answer())).add('https://jobs.example.com/other', CHOICE)
    expect(result.status).toBe('updated')
    expect(db.listJobs()).toHaveLength(1)
  })

  it('one request at a time; a cancel saves nothing and frees the gate', async () => {
    const gate = new AiGate()
    const s = service(new FakeResearchAdapter(() => answer(), 200), gate)
    const running = s.add(GIVEN, CHOICE)
    expect(gate.current?.kind).toBe('job_import')
    await expect(s.add(GIVEN, CHOICE)).rejects.toThrow(/E:aiBusy/)
    s.cancel()
    await expect(running).rejects.toThrow(/E:cancelled/)
    expect(gate.busy).toBe(false)
    expect(db.listJobs()).toEqual([])
  })

  it('demo answers cover a posting, a list, an unavailable page and a rule mismatch', async () => {
    const demo = (url: string) =>
      service(new FakeResearchAdapter((_n, prompt) => demoJobImportAnswer(prompt))).add(url, CHOICE)
    expect((await demo('https://jobs.demo.example/role-1')).status).toBe('added')
    expect((await demo('https://demo.example/careers')).status).toBe('not_a_job')
    expect((await demo('https://unavailable.demo.example/1')).status).toBe('unavailable')
    const mismatch = await demo('https://jobs.demo.example/mismatch')
    expect(mismatch.status === 'added' && mismatch.issues.map((i) => i.kind)).toContain('rule_violated')
    expect((await demo('https://jobs.demo.example/closed-1')).status === 'added').toBe(true)
  })

  it('demo mode covers the Ashby route with a local stand-in of the API', async () => {
    const demo = (url: string) =>
      new JobImportService({
        db,
        adapter: new FakeResearchAdapter(demoJobImportResponder()),
        fetch: demoAshbyFetch,
        canUse: async () => true
      }).add(url, CHOICE)
    const viaApi = await demo(`https://jobs.ashbyhq.com/demo/${DEMO_ASHBY_ID}`)
    expect(viaApi).toMatchObject({ status: 'added', via: 'ashby_api' })
    const unlisted = await demo(`https://jobs.ashbyhq.com/missing/${DEMO_ASHBY_ID}`)
    expect(unlisted).toMatchObject({ status: 'unavailable', source: { problem: 'not_in_board' } })
  })
})
