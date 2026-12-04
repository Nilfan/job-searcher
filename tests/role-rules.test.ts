import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { DRIZZLE_MIGRATIONS } from '../src/main/db/migrate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { EMPTY_CRITERIA } from '../src/shared/search/request'
import { makeResult } from './fixtures'

/** Plan 7.10: role search rules instead of the soft rules; retired "interesting product domains". */

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-role-rules-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** The data part of the migration (its columns already exist in a migrated test database). */
const dataSql = () => {
  const sql = Object.entries(DRIZZLE_MIGRATIONS).find(([name]) => name.endsWith('_role_rules_7_10'))![1]
  return sql
    .split('--> statement-breakpoint')
    .filter((part) => !/ALTER TABLE/.test(part))
    .join('\n')
}
const storeOld = (criteria: unknown) =>
  db.client
    .prepare(`UPDATE profile SET criteria_json = ?, retired_domains_json = '[]', domains_to_offer_json = '[]'`)
    .run(JSON.stringify(criteria))
const stored = () =>
  db.client
    .prepare('SELECT criteria_json AS c, retired_domains_json AS r, domains_to_offer_json AS o FROM profile')
    .get() as {
    c: string
    r: string
    o: string
  }

describe('migration', () => {
  it('moves preferred roles to target roles, keeps the domains as history and offer; running it twice changes nothing', () => {
    storeOld({
      hard: { excludedDomains: ['casino'] },
      soft: { preferredRoles: ['Frontend', 'Product Engineer'], interestingDomains: ['devtools', 'observability'] }
    })
    db.client.exec(dataSql())
    db.client.exec(dataSql())
    const row = stored()
    expect(JSON.parse(row.c)).toEqual({
      hard: { excludedDomains: ['casino'], targetRoles: ['Frontend', 'Product Engineer'] }
    })
    expect(JSON.parse(row.r)).toEqual(['devtools', 'observability'])
    expect(JSON.parse(row.o)).toEqual(['devtools', 'observability'])
    const profile = db.getProfile()
    expect(profile.criteria.hard.targetRoles).toEqual(['Frontend', 'Product Engineer'])
    expect(profile.criteria).not.toHaveProperty('soft')
    expect(profile.retiredDomains).toEqual(['devtools', 'observability'])
  })

  it('keeps target roles that are already set', () => {
    storeOld({ hard: { targetRoles: ['Staff Engineer'] }, soft: { preferredRoles: ['Frontend'] } })
    db.client.exec(dataSql())
    expect(JSON.parse(stored().c)).toEqual({ hard: { targetRoles: ['Staff Engineer'] } })
  })

  it('rules saved before it are read the same way even without the migration', () => {
    storeOld({ hard: {}, soft: { preferredRoles: ['Frontend'], interestingDomains: ['devtools'] } })
    expect(db.getProfile().criteria.hard.targetRoles).toEqual(['Frontend'])
  })
})

describe('retired domains', () => {
  beforeEach(() => {
    storeOld({ hard: {}, soft: { interestingDomains: ['devtools', 'Observability', 'maps'] } })
    db.client.exec(dataSql())
  })

  it('an existing interest area is not offered again', () => {
    db.addInterestArea({ name: 'observability', description: '', examples: [] })
    expect(db.getProfile().domainsToOffer).toEqual(['devtools', 'maps'])
  })

  it('adding one makes a switched-on area and stops offering it; history stays; no duplicates', () => {
    db.adoptRetiredDomain('DevTools')
    expect(db.listInterestAreas().map((a) => [a.name, a.active, a.origin])).toEqual([['devtools', true, 'custom']])
    expect(db.getProfile().domainsToOffer).toEqual(['Observability', 'maps'])
    expect(db.getProfile().retiredDomains).toEqual(['devtools', 'Observability', 'maps'])
    expect(() => db.adoptRetiredDomain('devtools')).toThrow(/E:notFound/)
    // Added by hand meanwhile: adopting it adds nothing, the offer just goes.
    db.addInterestArea({ name: 'Maps ', description: '', examples: [] })
    db.client.prepare(`UPDATE profile SET domains_to_offer_json = '["maps"]'`).run()
    db.adoptRetiredDomain('maps')
    expect(db.listInterestAreas()).toHaveLength(2)
  })

  it('dismissing stops the offer and keeps the history; saving rules does not touch either', () => {
    db.saveCriteria({ hard: { ...EMPTY_CRITERIA.hard, targetRoles: ['Frontend'] } })
    expect(db.getProfile().domainsToOffer).toHaveLength(3)
    db.dismissRetiredDomains()
    expect(db.getProfile()).toMatchObject({ domainsToOffer: [], retiredDomains: ['devtools', 'Observability', 'maps'] })
  })

  it('never reach the search prompt, and are not areas until the user adds them', async () => {
    const s = new SearchService({
      db,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult())),
      model: () => null,
      canUse: async () => true
    })
    const prompt = (await s.preview()).prompt
    expect(prompt).not.toContain('devtools')
    expect(prompt).not.toContain('Interesting product domains')
    expect(s.launchState().saved.areas.items).toEqual([])
  })
})

describe('target roles', () => {
  it('an empty list sets no role condition; a filled one is a required match by the real work', async () => {
    const s = new SearchService({
      db,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult())),
      model: () => null,
      canUse: async () => true
    })
    db.saveCriteria(EMPTY_CRITERIA)
    expect((await s.preview()).prompt).not.toContain('Target roles')
    db.saveCriteria({ hard: { ...EMPTY_CRITERIA.hard, targetRoles: ['Engineering Manager', 'Frontend IC'] } })
    const prompt = (await s.preview()).prompt
    expect(prompt).toContain('Target roles: the role must match at least one of: Engineering Manager; Frontend IC')
    expect(prompt).toContain('common equivalent titles count')
    expect(prompt).toContain('is not a confirmed match')
  })
})
