import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RejectedCandidate } from '../src/shared/search/result'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { restoreDropped } from '../src/main/search/dropped'
import { SearchService } from '../src/main/search/service'
import { makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-dropped-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React')
  db.setCompanyListStatus('Langfuse', 'rejected', 'Rejected')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const candidate = (over: Partial<RejectedCandidate> = {}): RejectedCandidate => ({
  company: 'Tracewise',
  title: 'Senior Frontend Engineer',
  url: 'https://jobs.lever.co/tracewise/1',
  summary: 'Tracing UI',
  locations: ['London, UK'],
  techStack: ['React'],
  reason: 'location',
  details: 'London office only',
  ...over
})

function search(result = makeResult()) {
  return new SearchService({
    db,
    adapter: new FakeResearchAdapter(() => JSON.stringify(result)),
    model: () => null,
    canUse: async () => true
  })
}

describe('dropped jobs', () => {
  it('keeps what a run dropped, with the reason; app-dropped jobs keep their full record', async () => {
    const result = {
      ...makeResult([makeJob({ company: 'Langfuse', atsJobId: 'lf', url: 'https://jobs.ashbyhq.com/langfuse/1' })]),
      rejected: [candidate(), candidate({ company: 'Dup', url: 'https://x.dev/1', reason: 'already_seen' })]
    }
    await search(result).run(() => {})
    const dropped = db.listDropped()
    expect(dropped.map((d) => [d.company, d.reason])).toEqual(
      expect.arrayContaining([
        ['Tracewise', 'location'],
        ['Langfuse', 'company_on_list']
      ])
    )
    expect(dropped).toHaveLength(2) // "already_seen" is not kept
    const langfuse = dropped.find((d) => d.company === 'Langfuse')!
    expect(db.droppedFinding(langfuse.id)?.url).toBe('https://jobs.ashbyhq.com/langfuse/1')
  })

  it('the same job dropped again is updated, not duplicated', async () => {
    const run1 = db.startRun('fake', null)
    db.recordDropped(run1, [candidate()])
    const run2 = db.startRun('fake', null)
    db.recordDropped(run2, [
      candidate({ url: 'https://jobs.lever.co/tracewise/1/?utm_source=x', details: 'Still London only' })
    ])
    const [d] = db.listDropped()
    expect(db.listDropped()).toHaveLength(1)
    expect(d).toMatchObject({ timesSeen: 2, details: 'Still London only' })
  })

  it('adding a model-dropped job creates an unverified job marked as added manually', () => {
    db.recordDropped(db.startRun('fake', null), [candidate()])
    const [d] = db.listDropped()
    const jobId = restoreDropped(db, d.id)
    const job = db.listJobs().find((j) => j.id === jobId)!
    expect(job).toMatchObject({ company: 'Tracewise', addedManually: true, techStack: ['React'], status: null })
    expect(job.finding.liveness.status).toBe('unconfirmed')
    expect(job.finding.frontendShare.level).toBe('unknown')
    expect(job.finding.countryFits).toEqual([])
    expect(db.listDropped()[0].restoredJobId).toBe(jobId)
    expect(restoreDropped(db, d.id)).toBe(jobId) // idempotent
    expect(db.listJobs()).toHaveLength(1)
  })

  it('adding an app-dropped job uses its full record', async () => {
    const full = makeJob({ company: 'Langfuse', atsJobId: 'lf', url: 'https://jobs.ashbyhq.com/langfuse/1' })
    await search(makeResult([full])).run(() => {})
    const d = db.listDropped().find((x) => x.company === 'Langfuse')!
    restoreDropped(db, d.id)
    const job = db.listJobs()[0]
    expect(job.finding.countryFits).toEqual(full.countryFits)
    expect(job.addedManually).toBe(true)
  })

  it('a job without a link cannot be added', () => {
    db.recordDropped(db.startRun('fake', null), [candidate({ url: null })])
    expect(() => restoreDropped(db, db.listDropped()[0].id)).toThrow(/E:noUrl/)
    expect(() => restoreDropped(db, 999)).toThrow(/E:notFound/)
  })

  it('a job found properly later is no longer "added manually"', () => {
    db.recordDropped(db.startRun('fake', null), [candidate()])
    restoreDropped(db, db.listDropped()[0].id)
    db.upsertJob(
      db.startRun('fake', null),
      makeJob({ url: 'https://jobs.lever.co/tracewise/1', atsJobId: null }),
      false
    )
    expect(db.listJobs()[0].addedManually).toBe(false)
  })
})
