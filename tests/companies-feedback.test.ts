import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { ratingFromKey } from '../src/renderer/src/shared/ui/ratingKeys'
import { makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-companies-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React') // plan 4.7: a search needs a saved resume
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const search = (jobs = [makeJob()]) =>
  new SearchService({
    db,
    adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult(jobs))),
    model: () => null,
    canUse: async () => true
  }).run(() => {})

describe('adding a company by name', () => {
  it('needs only the name; nothing else is filled in or looked up', () => {
    const id = db.addCompany('  Acme   Labs ')
    expect(db.getCompany(id)).toMatchObject({
      name: 'Acme Labs',
      origin: 'user',
      status: 'known',
      statusSource: null,
      nameAmbiguous: false,
      legacyReason: null,
      rating: null,
      note: null,
      website: null,
      product: null,
      industry: null,
      jobCount: 0,
      facts: { tasks: [], stack: [], hiringGeography: [], sources: [], unknowns: [] }
    })
    expect(db.listCompanies()).toEqual([{ name: 'Acme Labs', status: 'known' }]) // every company starts as Known
  })

  it('refuses empty, too long and duplicate names (legal suffixes ignored)', () => {
    db.addCompany('Acme')
    expect(() => db.addCompany('Acme GmbH')).toThrow(/E:companyExists\|Acme$/)
    expect(() => db.addCompany('   ')).toThrow(/E:companyNameEmpty/)
    expect(() => db.addCompany('x'.repeat(201))).toThrow(/E:companyNameTooLong/)
    expect(db.listCompanyRecords()).toHaveLength(1)
  })

  it('does not merge similar but different names', () => {
    db.addCompany('Peec AI')
    expect(() => db.addCompany('Peak AI')).not.toThrow()
    expect(db.listCompanyRecords().map((c) => c.name)).toEqual(['Peak AI', 'Peec AI'])
  })
})

describe('company status by id', () => {
  it('changes the status without a reason and without touching its rating or note', () => {
    const id = db.addCompany('Acme')
    db.setCompanyRating(id, 3)
    db.setCompanyNote(id, 'nice product')
    db.setCompanyListStatusById(id, 'excluded')
    expect(db.companyStatus('Acme')).toBe('excluded')
    expect(db.getCompany(id)).toMatchObject({
      statusSource: 'manual',
      legacyReason: null,
      rating: 3,
      note: 'nice product'
    })
    db.setCompanyListStatusById(id, 'known')
    expect(db.getCompany(id)).toMatchObject({ status: 'known', statusSource: 'manual', rating: 3 })
    expect(() => db.setCompanyListStatusById(id, null as never)).toThrow(/E:unknownStatus/)
    expect(() => db.setCompanyListStatusById(id, 'needs_clarification' as never)).toThrow(/E:unknownStatus/)
    expect(() => db.setCompanyListStatusById(id, 'banned' as never)).toThrow(/E:unknownStatus/)
    expect(() => db.setCompanyListStatusById(999, 'known')).toThrow(/E:notFound/)
  })

  it('a company put on the blacklist by hand drops its jobs from the next search', async () => {
    db.setCompanyListStatusById(db.addCompany('Example GmbH (DEMO)'), 'rejected')
    const run = await search()
    expect(run.jobs).toHaveLength(0)
    expect(run.rejected[0]).toMatchObject({ reason: 'company_on_list' })
  })
})

describe('found jobs and company cards', () => {
  it('a search links the job to the card added by hand and keeps the user fields of the card', async () => {
    const id = db.addCompany('Example (DEMO)')
    db.setCompanyRating(id, 4)
    db.setCompanyNote(id, 'dream company')
    const run = await search()
    expect(run.jobs[0].companyId).toBe(id)
    expect(db.getCompany(id)).toMatchObject({
      name: 'Example (DEMO)',
      origin: 'user',
      rating: 4,
      note: 'dream company',
      jobCount: 1
    })
  })

  it('a search creates a card for an unknown company, with no rating', async () => {
    const run = await search([makeJob({ company: 'Brand New Co' })])
    expect(db.getCompany(run.jobs[0].companyId!)).toMatchObject({
      name: 'Brand New Co',
      origin: 'search',
      rating: null,
      status: 'known',
      jobCount: 1
    })
  })

  it('rating the job does not rate the company and the other way round', async () => {
    const run = await search()
    const job = run.jobs[0]
    db.setJobRating(job.id, 1)
    expect(db.getCompany(job.companyId!)?.rating).toBeNull()
    db.setCompanyRating(job.companyId!, 4)
    expect(db.listJobs()[0].rating).toBe(1)
  })
})

describe('star keyboard', () => {
  it('moves with arrows, jumps with Home/End and digits, clears with Delete', () => {
    expect(ratingFromKey(null, 'ArrowRight', 4)).toBe(1)
    expect(ratingFromKey(3, 'ArrowRight', 4)).toBe(4)
    expect(ratingFromKey(4, 'ArrowRight', 4)).toBe(4)
    expect(ratingFromKey(1, 'ArrowLeft', 4)).toBe(1) // clearing is always explicit
    expect(ratingFromKey(null, 'ArrowLeft', 5)).toBe(1)
    expect(ratingFromKey(2, 'End', 5)).toBe(5)
    expect(ratingFromKey(5, 'Home', 5)).toBe(1)
    expect(ratingFromKey(1, '3', 5)).toBe(3)
    expect(ratingFromKey(1, '5', 4)).toBeUndefined()
    expect(ratingFromKey(3, 'Delete', 4)).toBeNull()
    expect(ratingFromKey(3, 'Backspace', 4)).toBeNull()
    expect(ratingFromKey(3, '0', 4)).toBeNull()
    expect(ratingFromKey(3, 'a', 4)).toBeUndefined()
  })
})

describe('renderer contract imports', () => {
  it('feedback enums stay free of zod, so the renderer bundle does not include it', () => {
    expect(readFileSync('src/shared/search/feedback.ts', 'utf8')).not.toMatch(/from ['"]zod['"]/)
  })
})
