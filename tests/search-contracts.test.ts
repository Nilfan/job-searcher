import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Codex, ThreadEvent } from '@openai/codex-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { CodexResearchAdapter, FakeResearchAdapter } from '../src/main/search/adapters'
import { normalizeCriteria } from '../src/main/search/criteria'
import { DEFAULT_CRITERIA } from '../src/main/search/defaults'
import { SearchService } from '../src/main/search/service'
import { EMPTY_CRITERIA, isBlacklisted } from '../src/shared/search/request'
import { LIST_COMPANIES, makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-contracts-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React') // plan 4.7: a search needs a saved resume
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const service = (adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult()))) =>
  new SearchService({ db, adapter, model: () => null, canUse: async () => true })

describe('normalizeCriteria', () => {
  it('trims, de-duplicates and drops empty or unknown entries', () => {
    const c = normalizeCriteria({
      hard: { excludedDomains: [' adult ', 'Adult', '', 42, 'gambling'], excludedCompanyCountries: 'UA' },
      soft: { preferredRoles: ['Frontend'], preferredRoleType: 'manager', allowNonSeniorTitles: false },
      sql: 'DROP TABLE jobs'
    })
    expect(c.hard.excludedDomains).toEqual(['adult', 'gambling'])
    expect(c.hard.excludedCompanyCountries).toEqual([]) // only a list of codes counts
    // Plan 7.10: no soft group any more; former preferred roles become the target roles. The removed "preferred
    // role type" choice and the older "titles without Senior" flag are not read.
    expect(c).not.toHaveProperty('soft')
    expect(c.hard.targetRoles).toEqual(['Frontend'])
    expect(c).not.toHaveProperty('sql')
  })

  it('treats missing rules as no rules, never as hidden defaults', () => {
    expect(normalizeCriteria(null)).toEqual(EMPTY_CRITERIA)
    expect(normalizeCriteria({})).toEqual(EMPTY_CRITERIA)
  })

  it('caps list size and item length', () => {
    const c = normalizeCriteria({ hard: { mustNotClaim: Array.from({ length: 80 }, (_, i) => `x${i}`.repeat(200)) } })
    expect(c.hard.mustNotClaim).toHaveLength(50)
    expect(c.hard.mustNotClaim[0].length).toBeLessThanOrEqual(300)
  })
})

describe('search rules in the profile', () => {
  it('a new database starts with the original rules, visible in the profile', () => {
    expect(db.getProfile().criteria).toEqual(DEFAULT_CRITERIA)
  })

  it('saves edits and keeps them after reopening', () => {
    db.saveCriteria({ ...EMPTY_CRITERIA, hard: { ...EMPTY_CRITERIA.hard, excludedDomains: ['casino'] } })
    db.close()
    db = new AppDb(join(dir, 'app.db'))
    expect(db.getCriteria().hard.excludedDomains).toEqual(['casino'])
    expect(db.getCriteria().hard.requiredFrameworksAnyOf).toEqual([])
  })

  it('migration v7 gives an existing profile exactly the rules the search used before', () => {
    db.close()
    rmSync(join(dir, 'app.db'))
    const v6 = new AppDb(join(dir, 'app.db'), { migrateTo: 6 })
    v6.client.exec(
      `INSERT INTO profile (id, countries_json, currency, wishes, updated_at) VALUES (1, '["Germany"]', 'EUR', '', 'x')`
    )
    v6.close()
    db = new AppDb(join(dir, 'app.db'))
    expect(db.schemaVersion).toBe(8)
    expect(db.getCriteria()).toEqual(DEFAULT_CRITERIA)
  })

  it('the prompt uses the stored rules only; a cleared rule disappears from the prompt', async () => {
    const s = service()
    expect((await s.preview()).prompt).toContain("React / Angular must be part of the role's main production stack")

    db.saveCriteria({
      hard: { ...EMPTY_CRITERIA.hard, excludedDomains: ['crypto casinos'] },
      // Plan 7.10: a retired soft field sent by an old client is not read, so never reaches the prompt.
      soft: { interestingDomains: ['map editors'] }
    })
    const prompt = (await s.preview()).prompt
    expect(prompt).toContain('Excluded product domains: crypto casinos.')
    expect(prompt).not.toContain('map editors')
    expect(prompt).not.toContain('main production stack')
    expect(prompt).not.toContain('Interesting product domains: observability')
    expect(prompt).not.toContain('reason "company_country"')
  })

  it('target roles are a required rule; soft influence comes only from wishes, areas and preferences', async () => {
    const prompt = (await service().preview()).prompt
    const hard = prompt.indexOf('# Hard rules')
    const soft = prompt.indexOf('# Soft preferences')
    expect(hard).toBeGreaterThan(0)
    expect(soft).toBeGreaterThan(hard)
    expect(prompt.slice(hard, soft)).toContain('Excluded seniority levels: Staff')
    // Plan 7.10: the former preferred roles are target roles among the hard rules, matched by the real work.
    expect(prompt.slice(hard, soft)).toContain(
      'Target roles: the role must match at least one of: Senior Frontend Engineer'
    )
    expect(prompt.slice(hard, soft)).toContain('a literal title match is not required')
    expect(prompt).not.toContain('Preferred roles')
    expect(prompt).not.toContain('Interesting product domains')
    expect(prompt).not.toMatch(/individual-contributor|engineering-manager/)
    expect(prompt).toContain('an unknown salary is not a reason to reject')
  })
})

describe('company list statuses', () => {
  it('only "rejected" and "excluded" are a blacklist', () => {
    expect(isBlacklisted('rejected')).toBe(true)
    expect(isBlacklisted('excluded')).toBe(true)
    expect(isBlacklisted('known')).toBe(false)
    expect(isBlacklisted('applied')).toBe(false)
    expect(isBlacklisted('interview')).toBe(false)
    expect(isBlacklisted(null)).toBe(false)
  })

  it('stores a new role at a "known" company, and does not merge similar names', async () => {
    for (const c of LIST_COMPANIES) {
      const id = db.setCompanyListStatus(c.name, c.status)
      if (c.ambiguousName) db.setCompanyNameAmbiguous(id, true)
    }
    const result = makeResult([
      makeJob({ company: 'Peec AI', atsJobId: 'p1', url: 'https://jobs.ashbyhq.com/peec/1' }),
      makeJob({ company: 'Peak AI', atsJobId: 'p2', url: 'https://jobs.ashbyhq.com/peak/2' })
    ])
    const run = await service(new FakeResearchAdapter(() => JSON.stringify(result))).run(() => {})
    expect(run.jobs.map((j) => j.company).sort()).toEqual(['Peak AI', 'Peec AI'])
    expect(db.companyStatus('Peak AI')).toBe('known')
    expect(db.getCompany(db.companyIdFor('Peak AI', 'user'))?.nameAmbiguous).toBe(true)
    expect(db.companyStatus('Peec AI')).toBe('known')
  })
})

describe('web access of research sessions', () => {
  function fakeCodex(events: ThreadEvent[] = []) {
    const started: Record<string, unknown>[] = []
    const codex = {
      startThread: (o: Record<string, unknown>) => {
        started.push(o)
        return {
          runStreamed: async () => ({
            events: (async function* () {
              yield* events
            })()
          })
        }
      }
    } as unknown as Codex
    return { codex, started }
  }
  const base = { sandboxMode: 'read-only', webSearchMode: 'live', model: 'm' } as const

  it('a search session keeps live web search', () => {
    const { codex, started } = fakeCodex()
    new CodexResearchAdapter(codex, () => ({ ...base })).startSession({ web: 'live' })
    expect(started[0]).toMatchObject({ webSearchMode: 'live', model: 'm' })
  })

  it('an offline session disables web search and network in the thread configuration', () => {
    const { codex, started } = fakeCodex()
    new CodexResearchAdapter(codex, () => ({ ...base, sandboxMode: 'workspace-write' })).startSession({ web: 'off' })
    expect(started[0]).toMatchObject({
      model: 'm',
      webSearchMode: 'disabled',
      webSearchEnabled: false,
      networkAccessEnabled: false,
      sandboxMode: 'read-only'
    })
  })

  it('an offline session fails if the model still reaches outside data', async () => {
    const { codex } = fakeCodex([
      { type: 'item.started', item: { id: '1', type: 'web_search', query: 'acme jobs' } } as ThreadEvent,
      { type: 'item.completed', item: { id: '2', type: 'agent_message', text: '{}' } } as ThreadEvent
    ])
    const session = new CodexResearchAdapter(codex, () => ({ ...base })).startSession({ web: 'off' })
    await expect(session.ask('x', {}, new AbortController().signal, () => {})).rejects.toThrow(
      /E:offlineToolUsed\|web_search/
    )
  })

  it('the job search asks for live web access', async () => {
    const adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult()))
    await service(adapter).run(() => {})
    expect(adapter.sessions).toEqual([{ web: 'live', provider: 'openai' }])
  })
})

describe('migration: preferred role type removed', () => {
  it('drops the stored role type and the old flag, keeps the other soft rules; running it twice changes nothing', async () => {
    const { DRIZZLE_MIGRATIONS } = await import('../src/main/db/migrate')
    const sql = Object.entries(DRIZZLE_MIGRATIONS).find(([name]) => name.endsWith('_drop_preferred_role_type'))![1]
    db.client.prepare('UPDATE profile SET criteria_json = ?').run(
      JSON.stringify({
        hard: { excludedDomains: ['casino'] },
        soft: {
          preferredRoles: ['Frontend'],
          allowNonSeniorTitles: true,
          preferredRoleType: 'manager',
          interestingDomains: ['devtools']
        }
      })
    )
    db.client.exec(sql)
    db.client.exec(sql)
    const stored = JSON.parse(
      String((db.client.prepare('SELECT criteria_json AS c FROM profile').get() as { c: string }).c)
    )
    expect(stored).toEqual({
      hard: { excludedDomains: ['casino'] },
      soft: { preferredRoles: ['Frontend'], interestingDomains: ['devtools'] }
    })
  })
})
