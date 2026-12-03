import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { DRIZZLE_MIGRATIONS } from '../src/main/db/migrate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { confirmedCountryTie } from '../src/main/search/country-rule'
import { normalizeCriteria } from '../src/main/search/criteria'
import { DEFAULT_CRITERIA } from '../src/main/search/defaults'
import { SearchService } from '../src/main/search/service'
import { matchCountry, normalizeCountryCodes, parseCountries } from '../src/shared/search/countries'
import { EMPTY_CRITERIA } from '../src/shared/search/request'
import type { CountryTie, JobFinding } from '../src/shared/search/result'
import { makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-countries-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const evidence = [
  { url: 'https://acme.example/offices', quote: 'Our office in Warsaw', checkedAt: '2026-12-02T10:00:00Z' }
]
const tie = (over: Partial<CountryTie> = {}): CountryTie => ({
  country: 'PL',
  result: 'confirmed',
  links: ['office'],
  summary: 'Office in Warsaw',
  evidence,
  ...over
})
const setCountries = (codes: string[]) =>
  db.saveCriteria({ ...EMPTY_CRITERIA, hard: { ...EMPTY_CRITERIA.hard, excludedCompanyCountries: codes } })

describe('typing countries', () => {
  it('understands codes and English or Russian names, keeps input order and drops repeats', () => {
    expect(parseCountries('Польша, Germany, ua, Украина, Ukraine, США, uk, Белоруссия, Czech Republic')).toEqual({
      codes: ['PL', 'DE', 'UA', 'US', 'GB', 'BY', 'CZ'],
      problems: []
    })
    expect(parseCountries(' , ,')).toEqual({ codes: [], problems: [] })
  })

  it('asks to clarify ambiguous or unknown input instead of guessing', () => {
    expect(matchCountry('Korea')).toMatchObject({ ok: false, kind: 'ambiguous', options: ['KR', 'KP'] })
    expect(matchCountry('Конго')).toMatchObject({ ok: false, kind: 'ambiguous' })
    expect(matchCountry('Narnia')).toMatchObject({ ok: false, kind: 'unknown', options: [] })
    expect(matchCountry('Ukr')).toMatchObject({ ok: false, kind: 'unknown', options: ['UA'] })
    expect(matchCountry('ZZ')).toMatchObject({ ok: false })
  })

  it('stores only known codes, upper case, without repeats', () => {
    expect(normalizeCountryCodes(['pl', 'PL', 'Poland', 'ZZ', 7, ' de '])).toEqual(['PL', 'DE'])
    expect(normalizeCountryCodes('UA')).toEqual([])
  })
})

describe('the setting', () => {
  it('replaces the Ukraine checkbox with the same meaning; a new profile has an empty list', () => {
    expect(normalizeCriteria({ hard: { excludeUkraineLinkedCompanies: true } }).hard.excludedCompanyCountries).toEqual([
      'UA'
    ])
    expect(normalizeCriteria({ hard: { excludeUkraineLinkedCompanies: false } }).hard.excludedCompanyCountries).toEqual(
      []
    )
    expect(normalizeCriteria({ hard: { excludedCompanyCountries: ['pl', 'XX'] } }).hard).toMatchObject({
      excludedCompanyCountries: ['PL']
    })
    expect(normalizeCriteria({ hard: { excludedCompanyCountries: ['pl'] } }).hard).not.toHaveProperty(
      'excludeUkraineLinkedCompanies'
    )
    expect(DEFAULT_CRITERIA.hard.excludedCompanyCountries).toEqual([])
    expect(db.getCriteria().hard.excludedCompanyCountries).toEqual([])
  })

  it('is saved apart from the job geography', () => {
    db.savePreferences({ countries: ['Armenia'], minSalary: null, currency: 'EUR', wishes: '' })
    setCountries(['PL', 'DE'])
    expect(db.getCriteria().hard.excludedCompanyCountries).toEqual(['PL', 'DE'])
    expect(db.getProfile().preferences.countries).toEqual(['AM'])
  })
})

describe('migration of stored data', () => {
  const sql = Object.entries(DRIZZLE_MIGRATIONS).find(([name]) => name.endsWith('_excluded_company_countries'))![1]
  const migrate = () => {
    for (const statement of sql.split('--> statement-breakpoint')) db.client.exec(statement)
  }

  it('turns the old checkbox into a country list and old Ukraine evidence into the Ukraine entry', () => {
    const company = db.addCompany('Acme')
    db.setCompanyListStatusById(company, 'excluded')
    const { jobId } = db.upsertJob(null, makeJob(), false)
    const oldTies = { result: 'confirmed', summary: 'Kyiv R&D', evidence }
    const { countryTies: _, ...rest } = makeJob() as JobFinding & { countryTies: unknown }
    db.client
      .prepare('UPDATE jobs SET finding_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...rest, ukraineTies: oldTies }), jobId)
    db.client
      .prepare(
        `INSERT INTO dropped_jobs (key, company, title, url, reason, details, first_seen_at, last_seen_at) VALUES ('k', 'Beta', 'FE', NULL, 'ukraine_ties', 'Kyiv office', 'x', 'x')`
      )
      .run()
    db.client.prepare('UPDATE profile SET criteria_json = ?').run(
      JSON.stringify({
        ...EMPTY_CRITERIA,
        hard: { ...EMPTY_CRITERIA.hard, excludedCompanyCountries: undefined, excludeUkraineLinkedCompanies: true }
      })
    )

    migrate()

    const stored = JSON.parse(
      String((db.client.prepare('SELECT criteria_json AS c FROM profile').get() as { c: string }).c)
    )
    expect(stored.hard.excludedCompanyCountries).toEqual(['UA'])
    expect(stored.hard).not.toHaveProperty('excludeUkraineLinkedCompanies')
    const raw = JSON.parse(
      String((db.client.prepare('SELECT finding_json AS f FROM jobs WHERE id = ?').get(jobId) as { f: string }).f)
    )
    expect(raw).not.toHaveProperty('ukraineTies')
    expect(raw.countryTies).toEqual([{ country: 'UA', result: 'confirmed', links: [], summary: 'Kyiv R&D', evidence }])
    expect(db.getJob(jobId)!.finding.countryTies[0]).toMatchObject({ country: 'UA', evidence })
    expect(db.listDropped()[0].reason).toBe('company_country')
    // The blacklist entry is not touched.
    expect(db.getCompany(company)).toMatchObject({ status: 'excluded', statusSource: 'manual' })
  })

  it('a switched-off checkbox becomes an empty list; running it twice changes nothing', () => {
    db.client
      .prepare('UPDATE profile SET criteria_json = ?')
      .run(JSON.stringify({ hard: { excludeUkraineLinkedCompanies: false }, soft: {} }))
    migrate()
    migrate()
    expect(db.getCriteria().hard.excludedCompanyCountries).toEqual([])
  })

  it('an old finding the migration missed is still read as the Ukraine entry', () => {
    const { jobId } = db.upsertJob(null, makeJob(), false)
    const { countryTies: _, ...rest } = makeJob() as JobFinding & { countryTies: unknown }
    db.client
      .prepare('UPDATE jobs SET finding_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...rest, ukraineTies: { result: 'unverified', summary: '', evidence: [] } }), jobId)
    expect(db.getJob(jobId)!.finding.countryTies).toEqual([
      { country: 'UA', result: 'unverified', links: [], summary: '', evidence: [] }
    ])
  })
})

describe('the rule in the search', () => {
  const search = (jobs: JobFinding[]) => {
    const adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult(jobs)))
    return { adapter, s: new SearchService({ db, adapter, model: () => null, canUse: async () => true }) }
  }

  it('the prompt names only the chosen countries; with none, there is no country rule and no country at all', async () => {
    const { s } = search([])
    const off = (await s.preview()).prompt
    expect(off).not.toContain('company_country')
    expect(off).toContain('"countryTies" is an empty list')
    expect(off).not.toMatch(/Ukrain/)

    setCountries(['PL', 'DE'])
    const on = (await s.preview()).prompt
    expect(on).toContain('in any of these countries: Poland (PL), Germany (DE)')
    expect(on).toContain('exactly one entry per country, in this order: Poland (PL), Germany (DE)')
    expect(on).toContain("Never infer a link from employees' nationality")
    expect(on).not.toMatch(/Ukrain/)
  })

  it('drops a job only for a confirmed, evidenced link, in manual and scheduled runs; the company is not touched', async () => {
    const jobs = [
      makeJob({
        company: 'Confirmed Co',
        url: 'https://a.example/1',
        atsJobId: 'job-1',
        title: 'Frontend 1',
        countryTies: [tie({ country: 'Poland' })]
      }),
      makeJob({
        company: 'Unverified Co',
        url: 'https://a.example/2',
        atsJobId: 'job-2',
        title: 'Frontend 2',
        countryTies: [tie({ result: 'unverified', links: [] })]
      }),
      makeJob({
        company: 'No Evidence Co',
        url: 'https://a.example/3',
        atsJobId: 'job-3',
        title: 'Frontend 3',
        countryTies: [tie({ evidence: [] })]
      }),
      makeJob({
        company: 'Other Country Co',
        url: 'https://a.example/4',
        atsJobId: 'job-4',
        title: 'Frontend 4',
        countryTies: [tie({ country: 'DE' })]
      })
    ]
    for (const trigger of ['manual', 'schedule'] as const) {
      db.close()
      rmSync(dir, { recursive: true, force: true })
      dir = mkdtempSync(join(tmpdir(), 'js-countries-'))
      db = new AppDb(join(dir, 'app.db'))
      db.setResume('cv.txt', 'Senior Frontend Engineer with React')
      setCountries(['PL'])
      const id = db.addCompany('Confirmed Co')
      db.setCompanyRating(id, 4)
      db.setCompanyNote(id, 'Great product')
      const { s } = search(jobs)
      if (trigger === 'manual') await s.run(() => {}, 'manual', (await s.preview()).id)
      else await s.run(() => {}, 'schedule')
      expect(
        db
          .listJobs()
          .map((j) => j.company)
          .sort()
      ).toEqual(['No Evidence Co', 'Other Country Co', 'Unverified Co'])
      const dropped = db.listDropped().find((d) => d.company === 'Confirmed Co')!
      expect(dropped.reason).toBe('company_country')
      expect(dropped.details).toContain('confirmed office in Poland (PL)')
      expect(db.getCompany(id)).toMatchObject({ rating: 4, note: 'Great product', status: 'known' })
    }
  })

  it('with no countries set, even a confirmed link drops nothing', async () => {
    const { s } = search([makeJob({ countryTies: [tie()] })])
    await s.run(() => {}, 'schedule')
    expect(db.listJobs()).toHaveLength(1)
    expect(confirmedCountryTie(makeJob({ countryTies: [tie()] }), [])).toBeNull()
  })

  it('a confirmed preview keeps its countries when the saved ones change meanwhile (plan 5.5)', async () => {
    const { s } = search([])
    const { fingerprint } = s.launchState()
    const before = await s.preview(undefined, fingerprint)
    expect(before.savedChanged).toBe(false)
    setCountries(['PL'])
    // The change is reported on the next preview, and the confirmed snapshot is not replaced by it.
    expect((await s.preview(before.params, fingerprint)).savedChanged).toBe(true)
    const again = await s.preview(before.params, fingerprint)
    const run = await s.run(() => {}, 'manual', again.id)
    expect(run.prompt).not.toContain('Poland (PL)')
  })
})
