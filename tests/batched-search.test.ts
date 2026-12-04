import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { jobUpdates } from '../src/main/search/updates'
import { MAX_PROMPT_SEEN_JOBS, type LaunchParams } from '../src/shared/search/launch'
import type { JobFinding, SearchResult } from '../src/shared/search/result'
import { makeJob, makeResult } from './fixtures'

/** Stage 6: a search as a series of saved batches. All with the fake adapter: no network, no plan usage. */

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-batches-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer. React, TypeScript.')
  db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: '' })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const job = (n: number, company = `Company ${n}`): JobFinding =>
  makeJob({ company, url: `https://jobs.ashbyhq.com/c/${n}`, atsJobId: `job-${n}` })

const more = { moreToSearch: true, next: 'Adjacent: developer tools' }

/** A service whose fake model answers batch `i` (0-based ask number) with `answers[i]`. */
function service(answers: (SearchResult | string | ((s: SearchService) => string))[], maxBatches = 4) {
  let s: SearchService
  const adapter = new FakeResearchAdapter((attempt) => {
    const a = answers[Math.min(attempt, answers.length - 1)]
    return typeof a === 'function' ? a(s) : typeof a === 'string' ? a : JSON.stringify(a)
  })
  s = new SearchService({ db, adapter, model: () => null, canUse: async () => true, maxBatches })
  return { s, adapter }
}

async function runWith(s: SearchService, edit: (d: LaunchParams) => void = () => {}) {
  const d = structuredClone(s.launchState().saved)
  edit(d)
  const preview = await s.preview(d)
  return s.run(() => {}, 'manual', preview.id)
}

describe('Stage 6: the job limit across batches', () => {
  it('limit 2: duplicates and rejected do not count, an overfull batch is capped, no batch after the limit', async () => {
    // Stored before the run: found again, so it does not use a place.
    db.upsertJob(null, job(9), false)
    const rejected = {
      company: 'Nope',
      title: 'Backend',
      url: null,
      summary: 'Backend role',
      locations: [],
      techStack: [],
      reason: 'role_type' as const,
      details: 'Backend'
    }
    const { s, adapter } = service([
      { ...makeResult([job(1), job(9)], more), rejected: [rejected] },
      makeResult([job(2), job(3), job(4)], more),
      makeResult([job(5)], more)
    ])
    const run = await runWith(s, (d) => (d.maxJobs = 2))

    expect(adapter.prompts).toHaveLength(2) // no third batch
    expect(adapter.prompts[1]).toContain('Places left: 1 of the job limit 2')
    expect(adapter.prompts[1]).toContain('https://jobs.ashbyhq.com/c/1') // accepted so far, not to repeat
    expect(run.status).toBe('completed')
    expect(run.stopReason).toBe('limit')
    expect(run.partial).toBe(false)
    const fresh = run.jobs.filter((j) => j.change === 'new').map((j) => j.company)
    expect(fresh).toEqual(['Company 1', 'Company 2'])
    expect(run.jobs.find((j) => j.company === 'Company 9')?.change).toBe('seen')
    expect(run.rejected.filter((r) => r.reason === 'over_limit').map((r) => r.company)).toEqual([
      'Company 3',
      'Company 4'
    ])
    expect(run.batches.map((b) => [b.status, b.accepted])).toEqual([
      ['done', 1],
      ['done', 1]
    ])
  })

  it('a first batch that fills the limit ends the run without a second call', async () => {
    const { s, adapter } = service([makeResult([job(1), job(2)], more)])
    const run = await runWith(s, (d) => (d.maxJobs = 2))
    expect(adapter.prompts).toHaveLength(1)
    expect(run.stopReason).toBe('limit')
  })
})

describe('Stage 6: partial results', () => {
  it('batch 1 saved, batch 2 fails: the run is partial, findings and user data stay; a rerun adds no duplicates', async () => {
    // A stored job the user rated: batch 1 finds it again.
    const stored = db.upsertJob(null, job(7), false).jobId
    db.setJobRating(stored, 5)
    db.setJobNote(stored, 'my note')
    const { s } = service([
      makeResult([job(1), job(7)], more),
      () => {
        throw new Error('network down')
      }
    ])
    const run = await runWith(s)
    expect(run.status).toBe('failed')
    expect(run.partial).toBe(true)
    expect(run.stopReason).toBe('error')
    expect(run.jobs.map((j) => j.company).sort()).toEqual(['Company 1', 'Company 7'])
    expect(run.queries).toEqual(['senior frontend react berlin'])
    expect(run.batches.map((b) => b.status)).toEqual(['done', 'failed'])
    expect(run.batches[1].error).toContain('network down')
    expect(db.getJob(stored)).toMatchObject({ rating: 5, note: 'my note' })

    const again = service([makeResult([job(1), job(7)])])
    const rerun = await runWith(again.s)
    expect(rerun.jobs.every((j) => j.change === 'seen')).toBe(true)
    expect(db.listJobs()).toHaveLength(2)
  })

  it('a stop during batch 2 keeps batch 1 and is marked cancelled and partial', async () => {
    const { s } = service([
      makeResult([job(1)], more),
      (svc) => {
        svc.cancel()
        throw new Error('aborted')
      }
    ])
    const run = await runWith(s)
    expect(run).toMatchObject({ status: 'cancelled', stopReason: 'cancelled', partial: true })
    expect(run.jobs).toHaveLength(1)
    expect(run.batches.map((b) => b.status)).toEqual(['done', 'cancelled'])
  })

  it('an answer that fails twice ends the run; earlier batches stay', async () => {
    const { s, adapter } = service([makeResult([job(1)], more), 'not json', 'still not json'])
    const run = await runWith(s)
    expect(adapter.prompts).toHaveLength(3) // batch 1, batch 2, one repair
    expect(run).toMatchObject({ status: 'failed', stopReason: 'error', partial: true })
    expect(run.error).toMatch(/E:schemaFailedTwice/)
    expect(run.jobs).toHaveLength(1)
  })

  it('after a restart an unfinished run is interrupted and shows what its batches saved', () => {
    const runId = db.startRun('fake', null)
    const first = db.startBatch(runId, null)
    db.saveBatch(runId, first, {
      result: makeResult([job(1)], more),
      isDemo: true,
      decide: () => 'store',
      prompt: null
    })
    db.startBatch(runId, null) // the app closed during batch 2
    expect(db.markInterruptedRuns()).toBe(1)
    const run = db.getRun(runId)!
    expect(run).toMatchObject({ status: 'interrupted', stopReason: 'interrupted', partial: true })
    expect(run.jobs).toHaveLength(1)
    expect(run.batches.map((b) => b.status)).toEqual(['done', 'failed'])
  })
})

describe('Stage 6: budget, exhausted directions and memory', () => {
  it('the batch budget stops a model that always has more to search', async () => {
    const { s, adapter } = service([makeResult([], more)], 3)
    const run = await runWith(s)
    expect(adapter.prompts).toHaveLength(3)
    expect(run).toMatchObject({ status: 'completed', stopReason: 'budget', partial: false })
    expect(adapter.prompts[2]).toContain('Batch 3 of at most 3')
  })

  it('an exhausted search ends with that reason; the next run sees the directions and queries done', async () => {
    const exhausted = {
      directions: [
        { text: 'Tracing UIs', path: 'jobs_to_employers' as const, outcome: 'exhausted' as const, reason: 'No more' },
        {
          text: 'Observability vendors',
          path: 'companies_to_roles' as const,
          outcome: 'unsuitable' as const,
          reason: 'Few vendors in Germany'
        }
      ],
      employersReviewed: ['Tracer GmbH'],
      moreToSearch: false
    }
    const first = service([makeResult([job(1)], exhausted)])
    const run = await runWith(first.s)
    expect(run.stopReason).toBe('exhausted')
    expect(run.plan).toMatchObject({ automatic: true, sources: ['web_search'], maxBatches: 4 })

    const history = first.s.launchState().saved.history.items
    expect(history[0].done).toEqual({
      directions: [
        { text: 'Tracing UIs', outcome: 'exhausted', reason: 'No more' },
        { text: 'Observability vendors', outcome: 'unsuitable', reason: 'Few vendors in Germany' }
      ],
      queries: ['senior frontend react berlin'],
      employers: ['Tracer GmbH']
    })

    const second = service([makeResult([])])
    const run2 = await runWith(second.s)
    const prompt = second.adapter.prompts[0]
    expect(prompt).toContain('"outcome": "exhausted"')
    expect(prompt).toContain('Tracer GmbH')
    expect(prompt).toContain('Do not repeat exhausted directions')
    expect(run2.plan?.previous[0]).toMatchObject({ directions: ['Tracing UIs', 'Observability vendors'] })
    expect(run2.plan?.previous[0].exhausted).toEqual(['Tracing UIs'])

    // History switched off for one run: none of it is sent.
    const third = service([makeResult([])])
    await runWith(third.s, (d) => (d.history.include = false))
    expect(third.adapter.prompts[0]).not.toContain('Tracer GmbH')
  })

  it('the follow-up batches keep the confirmed snapshot: a ban lifted for the run is not re-applied', async () => {
    const id = db.addCompany('Banned Co')
    db.setCompanyListStatusById(id, 'excluded')
    const { s } = service([makeResult([job(1)], more), makeResult([job(2, 'Banned Co')])])
    const run = await runWith(s, (d) => {
      for (const c of d.companies) c.excluded = false // lifted for this run only
    })
    expect(run.jobs.map((j) => j.company)).toContain('Banned Co')
    // The next run uses the saved ban again.
    const next = service([makeResult([job(3, 'Banned Co')])])
    const run2 = await runWith(next.s)
    expect(run2.jobs).toHaveLength(0)
    expect(run2.rejected[0]).toMatchObject({ company: 'Banned Co', reason: 'company_on_list' })
  })

  it('the plan names only the web search as a source, whatever ATS the prompt mentions', async () => {
    const { s } = service([makeResult([])])
    const run = await runWith(s, (d) => {
      d.direction = { mode: 'custom', text: 'Tracing UIs', options: [], picked: [], optionsFor: null }
    })
    expect(run.plan).toMatchObject({
      automatic: false,
      directions: ['Tracing UIs'],
      sources: ['web_search'],
      paths: ['jobs_to_employers', 'companies_to_roles']
    })
    expect(run.plan?.exampleQueries[0]).toContain('Tracing UIs')
  })
})

describe('Stage 6: found again and changed', () => {
  it('only a significant change is an update; the same content seen again is not', () => {
    const before = makeJob()
    expect(
      jobUpdates(before, { ...before, techStack: ['typescript', 'd3', 'REACT'], liveness: { ...before.liveness } })
    ).toEqual([])
    const changed = jobUpdates(before, {
      ...before,
      salaries: [{ ...before.salaries[0], min: 95000 }],
      locations: [{ text: 'Remote, Germany', country: 'Germany', mode: 'remote' }]
    })
    expect(changed.map((u) => u.field)).toEqual(['locations', 'salary'])
    expect(changed[1].to).toContain('95000–110000 EUR')
  })

  it('a run shows the update of a job found again', async () => {
    db.upsertJob(null, job(1), false)
    const { s } = service([makeResult([{ ...job(1), title: 'Staff Frontend Engineer' }])])
    const run = await runWith(s)
    expect(run.jobs[0]).toMatchObject({ change: 'seen' })
    expect(run.jobs[0].updates).toEqual([
      { field: 'title', from: 'Senior Frontend Engineer', to: 'Staff Frontend Engineer' }
    ])
  })
})

describe('Stage 6: compact context', () => {
  it('lists only the latest stored roles and says how many are left out', async () => {
    for (let n = 1; n <= MAX_PROMPT_SEEN_JOBS + 10; n++) db.upsertJob(null, job(n), false)
    const { s } = service([makeResult([])])
    const preview = await s.preview()
    expect(preview.prompt).toContain('10 older stored roles are not listed here')
    expect(preview.prompt).not.toContain('"url": "https://jobs.ashbyhq.com/c/10"')
    expect(preview.prompt).toContain(`https://jobs.ashbyhq.com/c/${MAX_PROMPT_SEEN_JOBS + 10}`)
  })

  it('a prompt that does not fit is refused before sending, nothing is cut', async () => {
    const { s, adapter } = service([makeResult([])])
    const d = structuredClone(s.launchState().saved)
    for (let n = 0; n < 1200; n++)
      d.companies.push({
        name: `Company with a rather long name number ${n} ${'x'.repeat(100)}`,
        status: 'known',
        ambiguousName: false,
        excluded: false,
        addedForRun: true
      })
    await expect(s.preview(d)).rejects.toThrow(/E:promptTooLong/)
    expect(adapter.prompts).toHaveLength(0)
  })
})

describe('Stage 7: checking postings', () => {
  const closed = (n: number) =>
    makeJob({
      company: `Closed ${n}`,
      url: `https://jobs.ashbyhq.com/closed/${n}`,
      atsJobId: `closed-${n}`,
      liveness: { status: 'closed', reason: 'No longer accepting applications', evidence: [] }
    })

  it('a closed job is stored as an example, outside the limit and the active selection', async () => {
    const { s } = service([makeResult([closed(1), job(1), job(2)])])
    const run = await runWith(s, (d) => (d.maxJobs = 2))
    expect(run.stopReason).toBe('limit')
    const stored = db.listJobs()
    expect(stored.map((j) => j.company).sort()).toEqual(['Closed 1', 'Company 1', 'Company 2'])
    expect(stored.find((j) => j.company === 'Closed 1')?.validity).toBe('closed')
    // Two places, both used by open jobs: the closed one did not take a place.
    expect(run.rejected.filter((r) => r.reason === 'over_limit')).toHaveLength(0)
  })

  it('tells closed, wrong location, unavailable source and unconfirmed apart', () => {
    const save = (n: number, over: Parameters<typeof makeJob>[0]) =>
      db.getJob(
        db.upsertJob(null, makeJob({ url: `https://x.example/${n}`, atsJobId: `x${n}`, ...over }), false).jobId
      )!
    const live = (status: JobFinding['liveness']['status']) => ({ status, reason: 'r', evidence: [] })
    expect(save(1, { liveness: live('closed') }).validity).toBe('closed')
    expect(save(2, { liveness: live('source_unavailable') }).validity).toBe('source_unavailable')
    expect(save(3, { liveness: live('unconfirmed') }).validity).toBe('unconfirmed')
    expect(
      save(4, {
        countryFits: [
          { country: 'Germany', status: 'not_eligible', reasons: ['US only'], evidence: [] },
          { country: 'Armenia', status: 'not_eligible', reasons: ['US only'], evidence: [] }
        ]
      }).validity
    ).toBe('wrong_location')
    expect(save(5, {}).validity).toBe('open')
  })

  it('the brief takes level, team, responsibilities and conditions from the posting; the rest stays unknown', () => {
    const id = db.upsertJob(null, makeJob({ posting: { ...job(1).posting, unknowns: ['salary'] } }), false).jobId
    const brief = db.getJob(id)!.brief!
    expect(brief).toMatchObject({
      level: 'Senior',
      team: 'Tracing UI',
      responsibilities: ['Build the trace waterfall'],
      conditions: ['Hybrid, 2 days in Berlin'],
      autonomy: null
    })
    expect(brief.unknowns).toEqual(expect.arrayContaining(['autonomy', 'salary']))
    expect(brief.unknowns).not.toContain('level')
  })
})
