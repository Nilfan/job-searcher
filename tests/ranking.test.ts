import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { assessFinding } from '../src/main/search/assess'
import { buildSearchPrompt, preferenceRefs } from '../src/main/search/prompt'
import { SearchService } from '../src/main/search/service'
import { launchRequest } from '../src/main/search/launch'
import { rankJobs, type JobAssessment } from '../src/shared/search/assessment'
import type { LaunchParams } from '../src/shared/search/launch'
import type { JobFinding, SearchResult } from '../src/shared/search/result'
import { makeJob, makeResult } from './fixtures'

/** Stage 8: assessment, ranking, hard rules and companies to watch. Fake adapter only: no network. */

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-rank-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer. React, TypeScript.')
  db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: '' })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const job = (n: number, over: Partial<JobFinding> = {}): JobFinding =>
  makeJob({ company: `Company ${n}`, url: `https://jobs.ashbyhq.com/c/${n}`, atsJobId: `job-${n}`, ...over })
const assessment = (over: Partial<JobFinding['assessment']>): JobFinding['assessment'] => ({
  ...makeJob().assessment,
  ...over
})

function service(answers: SearchResult[]) {
  const adapter = new FakeResearchAdapter((attempt) => JSON.stringify(answers[Math.min(attempt, answers.length - 1)]))
  return new SearchService({ db, adapter, model: () => null, canUse: async () => true })
}

async function runWith(s: SearchService, edit: (d: LaunchParams) => void = () => {}) {
  const d = structuredClone(s.launchState().saved)
  edit(d)
  const preview = await s.preview(d)
  return s.run(() => {}, 'manual', preview.id)
}

describe('Stage 8: hard rules apart from interest', () => {
  it('a violated hard rule drops the role however high its interest; it takes no place', async () => {
    const broken = job(1, {
      assessment: assessment({
        interest: 'high',
        hardRules: [{ rule: 'Target roles', status: 'violated', reason: 'Backend role' }]
      })
    })
    const run = await runWith(service([makeResult([broken, job(2)])]), (d) => (d.maxJobs = 1))
    expect(run.jobs.map((j) => j.company)).toEqual(['Company 2'])
    const drop = run.rejected.find((r) => r.company === 'Company 1')
    expect(drop?.reason).toBe('hard_rule')
    expect(drop?.details).toContain('Target roles')
    expect(run.stopReason).toBe('limit')
  })
})

describe('Stage 8: the app assessment', () => {
  it('keeps rule fit, interest and confirmation apart', () => {
    const fits = assessFinding(job(1), [], 1, 'now')
    expect(fits).toMatchObject({ constraintsFit: 'fits', interest: 'high', confirmation: 'confirmed' })

    const unclear = assessFinding(
      job(2, {
        countryFits: [{ country: 'Germany', status: 'unclear', reasons: [], evidence: [] }],
        workAuthorization: { status: 'requires_existing_right_to_work', evidence: [] },
        assessment: assessment({ interest: 'low' })
      }),
      [],
      1,
      'now'
    )
    expect(unclear.constraintsFit).toBe('unclear')
    expect(unclear.constraintNotes).toEqual(['country_unclear', 'work_auth'])
    expect(unclear.confirmation).toBe('partial') // open, but no country evidence

    const unconfirmed = assessFinding(
      job(3, { liveness: { status: 'source_unavailable', reason: '403', evidence: [] } }),
      [],
      1,
      'now'
    )
    expect(unconfirmed.confirmation).toBe('unconfirmed')
  })

  it('resolves cited preferences by id; an unknown id is dropped', () => {
    const refs = preferenceRefs({
      signals: {
        company: [{ origin: 'user', text: 'Developer tools', direction: 'more', tentative: false }],
        job: [{ origin: 'model', text: 'Data-heavy UIs', direction: 'more', tentative: false }]
      },
      areas: [{ name: 'Observability', description: '', examples: [] }]
    })
    expect(refs.map((r) => r.id)).toEqual(['C1', 'J1', 'A1'])
    const a = assessFinding(
      job(1, {
        assessment: assessment({
          preferences: [
            { id: 'c1', effect: 'supports', reason: 'Builds a developer tool' },
            { id: 'A1', effect: 'supports', reason: 'Tracing product' },
            { id: 'X9', effect: 'against', reason: 'invented' }
          ]
        })
      }),
      refs,
      1,
      'now'
    )
    expect(a.preferences).toEqual([
      expect.objectContaining({ id: 'C1', kind: 'company', text: 'Developer tools', effect: 'supports' }),
      expect.objectContaining({ id: 'A1', kind: 'area', text: 'Observability' })
    ])
  })

  it('ranks rule fit first: a violation stays last however interesting', () => {
    const a = (constraintsFit: JobAssessment['constraintsFit'], interest: JobAssessment['interest']) => ({
      name: `${constraintsFit}-${interest}`,
      assessment: { ...assessFinding(job(1), [], 1, 'now'), constraintsFit, interest }
    })
    const ranked = rankJobs([
      a('violates', 'high'),
      a('unclear', 'high'),
      a('fits', 'low'),
      { name: 'none', assessment: null },
      a('fits', 'high')
    ])
    expect(ranked.map((x) => x.name)).toEqual(['fits-high', 'fits-low', 'unclear-high', 'violates-high', 'none'])
  })

  it('is stored per run and never touches the user stars', async () => {
    const id = db.upsertJob(null, job(1), false).jobId
    db.setJobRating(id, 2)
    const run = await runWith(service([makeResult([job(1, { assessment: assessment({ interest: 'high' }) })])]))
    expect(run.jobs[0].assessment).toMatchObject({ runId: run.id, interest: 'high', constraintsFit: 'fits' })
    expect(db.getJob(id)!.rating).toBe(2)
    expect(db.getJob(id)!.assessment?.runId).toBe(run.id)
  })

  it('the prompt gives ids and asks for the three parts', () => {
    const s = service([makeResult()])
    const params = s.launchState().saved
    const prompt = buildSearchPrompt(launchRequest(params, '2026-12-04T10:00:00Z', 'UTC', 4))
    expect(prompt).toContain('# Assessment of every reported role')
    expect(prompt).toContain('reason "hard_rule"')
    expect(prompt).toContain('not a chance of being hired')
    expect(prompt).toContain('batch.watchCompanies')
  })
})

describe('Stage 8: companies to watch', () => {
  it('kept apart from the jobs; blacklisted and companies with a stored job are left out', async () => {
    db.setCompanyListStatus('Banned Co', 'excluded')
    const run = await runWith(
      service([
        makeResult([job(1)], {
          watchCompanies: [
            { company: 'Watch Me', website: 'https://watch.example', reason: 'Tracing UI, no open role' },
            { company: 'Banned Co', website: null, reason: 'fits' },
            { company: 'Company 1', website: null, reason: 'has a job in this batch' }
          ]
        })
      ])
    )
    expect(run.watch).toEqual([expect.objectContaining({ name: 'Watch Me', reason: 'Tracing UI, no open role' })])
    const card = db.listCompanyRecords().find((c) => c.name === 'Watch Me')!
    expect(card).toMatchObject({ watch: { reason: 'Tracing UI, no open role', runId: run.id }, status: 'known' })
    expect(card.website).toBe('https://watch.example')
    expect(run.watch[0].companyId).toBe(card.id)
    expect(db.listCompanyRecords().find((c) => c.name === 'Banned Co')?.watch).toBeNull()
    expect(run.jobs.map((j) => j.company)).toEqual(['Company 1'])
  })

  it('a later stored job of the company ends the watch', async () => {
    await runWith(
      service([makeResult([], { watchCompanies: [{ company: 'Company 7', website: null, reason: 'no role yet' }] })])
    )
    expect(db.listCompanyRecords().find((c) => c.name === 'Company 7')?.watch).not.toBeNull()
    await runWith(service([makeResult([job(7)])]))
    expect(db.listCompanyRecords().find((c) => c.name === 'Company 7')?.watch).toBeNull()
  })
})
