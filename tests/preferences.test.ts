import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Codex, ThreadEvent } from '@openai/codex-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { demoPreferenceAnswer } from '../src/main/preferences/demo'
import { PreferenceService } from '../src/main/preferences/service'
import { capConfidence, parsePreferenceOutput } from '../src/main/preferences/validate'
import { CodexResearchAdapter, FakeResearchAdapter } from '../src/main/search/adapters'
import type { Insight } from '../src/shared/search/preferences'
import { makeJob } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-prefs-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const insight = (ids: number[], over: Partial<Insight> = {}): Insight => ({
  statement: 'Developer tools',
  attitude: 'attracts',
  supportingIds: ids,
  explanation: 'Rated high',
  confidence: 'high',
  gaps: [],
  ...over
})

const companyAnswer = (ids: number[], over: Record<string, unknown> = {}) =>
  JSON.stringify({
    summary: 'Likes devtools',
    industries: [insight(ids)],
    products: [],
    tasks: [],
    traits: [],
    directions: [],
    gaps: [],
    ...over
  })

const jobAnswer = (ids: number[]) =>
  JSON.stringify({
    summary: 'Likes product frontend',
    responsibilities: [insight(ids)],
    productTasks: [],
    stack: [],
    ownership: [],
    team: [],
    workFormat: [],
    avoid: [],
    gaps: []
  })

function service(adapter: FakeResearchAdapter) {
  return new PreferenceService({ db, adapter, model: () => 'test-model', canUse: async () => true })
}

/** Three rated companies (one with a note) and one unrated. */
function rateCompanies(): number[] {
  const a = db.addCompany('Acme')
  const b = db.addCompany('Beta')
  const c = db.addCompany('Gamma')
  db.addCompany('Unrated Co')
  db.setCompanyRating(a, 4)
  db.setCompanyNote(a, 'Great trace UI')
  db.setCompanyRating(b, 3)
  db.setCompanyRating(c, 1)
  return [a, b, c]
}

describe('building a preference profile', () => {
  it('without any rating explains the next step and does not call the model', async () => {
    db.addCompany('Acme')
    const adapter = new FakeResearchAdapter(() => 'unused')
    const result = await service(adapter).build('company')
    expect(result).toEqual({ status: 'no_input' })
    expect(adapter.prompts).toEqual([])
    expect(adapter.sessions).toEqual([])
    expect(db.latestPreferenceProfile('company')).toBeNull()
  })

  it('reads only rated or noted records, offline, and saves version 1 with its inputs', async () => {
    const ids = rateCompanies()
    const adapter = new FakeResearchAdapter(() => companyAnswer(ids))
    const result = await service(adapter).build('company')

    expect(adapter.sessions).toEqual([{ web: 'off' }])
    const prompt = adapter.prompts[0]
    expect(prompt).toContain('Great trace UI')
    expect(prompt).toContain('"name": "Acme"')
    expect(prompt).not.toContain('Unrated Co')
    expect(prompt).toContain('no web access')

    if (result.status !== 'built') throw new Error('not built')
    expect(result.changedDuringBuild).toBe(false)
    expect(result.profile).toMatchObject({ kind: 'company', version: 1, model: 'test-model' })
    expect(result.profile.content).toMatchObject({ preliminary: true, recordCount: 3, truncated: 0 })
    expect(result.profile.records.map((r) => r.id).sort()).toEqual([...ids].sort())
    expect(
      service(adapter)
        .state()
        .find((s) => s.kind === 'company')
    ).toMatchObject({
      stale: false,
      inputCount: 3,
      building: false
    })
  })

  it('a closed rated job is still an example of interest', async () => {
    const { jobId } = db.upsertJob(
      null,
      makeJob({ liveness: { status: 'closed', reason: 'Filled', evidence: [] } }),
      false
    )
    db.setJobRating(jobId, 5)
    const adapter = new FakeResearchAdapter(() => jobAnswer([jobId]))
    const result = await service(adapter).build('job')
    expect(adapter.prompts[0]).toContain('"closed": true')
    expect(result.status).toBe('built')
  })

  it('numbers versions per kind and keeps earlier ones', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => companyAnswer(ids)))
    await s.build('company')
    await s.build('company')
    expect(db.latestPreferenceProfile('company')?.version).toBe(2)
    expect(db.latestPreferenceProfile('job')).toBeNull()
  })
})

describe('validation of the answer', () => {
  it('caps confidence by the number of supporting records', () => {
    expect(capConfidence(insight([1])).confidence).toBe('low')
    expect(capConfidence(insight([1, 1])).confidence).toBe('low') // the same record twice is still one
    expect(capConfidence(insight([1, 2])).confidence).toBe('medium')
    expect(capConfidence(insight([1, 2, 3])).confidence).toBe('high')
    expect(capConfidence(insight([1, 2, 3], { confidence: 'low' })).confidence).toBe('low')
  })

  it('rejects cited ids that were not sent and insights without support', () => {
    const out = parsePreferenceOutput(
      'company',
      companyAnswer([1], { traits: [insight([99]), insight([])] }),
      new Set([1, 2])
    )
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.errors.join('\n')).toContain('traits.0.supportingIds: 99 is not one of the records')
      expect(out.errors.join('\n')).toContain('traits.1.supportingIds: cite at least one record')
    }
  })

  it('asks for one repair, then saves the repaired answer', async () => {
    const ids = rateCompanies()
    const adapter = new FakeResearchAdapter((attempt) => (attempt === 0 ? companyAnswer([999]) : companyAnswer(ids)))
    const result = await service(adapter).build('company')
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('999 is not one of the records')
    expect(result.status).toBe('built')
  })

  it('a second invalid answer saves nothing and keeps the previous version', async () => {
    const ids = rateCompanies()
    await service(new FakeResearchAdapter(() => companyAnswer(ids))).build('company')
    const adapter = new FakeResearchAdapter(() => 'not json')
    await expect(service(adapter).build('company')).rejects.toThrow(/E:schemaFailedTwice/)
    expect(adapter.prompts).toHaveLength(2)
    expect(db.latestPreferenceProfile('company')?.version).toBe(1)
  })

  it('the demo answer passes the same validation', () => {
    const ids = rateCompanies()
    const { records } = db.preferenceInputs('company')
    const prompt = `PROFILE: company\n<<<RECORDS\n${JSON.stringify(records)}\nRECORDS>>>`
    expect(parsePreferenceOutput('company', demoPreferenceAnswer(prompt), new Set(ids)).ok).toBe(true)
  })
})

describe('outdated profiles', () => {
  it('a rating or note change marks the profile outdated without calling the model', async () => {
    const ids = rateCompanies()
    const adapter = new FakeResearchAdapter(() => companyAnswer(ids))
    const s = service(adapter)
    await s.build('company')
    const stale = () => s.state().find((x) => x.kind === 'company')!.stale
    expect(stale()).toBe(false)
    db.setCompanyNote(ids[1], 'actually boring')
    expect(stale()).toBe(true)
    expect(adapter.prompts).toHaveLength(1)
    // The job profile is a separate input.
    expect(s.state().find((x) => x.kind === 'job')!.stale).toBe(false)
  })

  it('a change made while the model works leaves the new version outdated', async () => {
    const ids = rateCompanies()
    const adapter = new FakeResearchAdapter(() => {
      db.setCompanyRating(ids[2], 2) // the user rates during the build
      return companyAnswer(ids)
    })
    const s = service(adapter)
    const result = await s.build('company')
    expect(result.status === 'built' && result.changedDuringBuild).toBe(true)
    expect(s.state().find((x) => x.kind === 'company')!.stale).toBe(true)
  })
})

describe('cancel, busy and errors', () => {
  it('cancel saves nothing and frees the service', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => companyAnswer(ids), 200))
    const run = s.build('company')
    expect(s.busy).toBe(true)
    await expect(s.build('job')).rejects.toThrow(/E:preferencesBusy/)
    s.cancel()
    await expect(run).rejects.toThrow(/E:cancelled/)
    expect(s.busy).toBe(false)
    expect(db.latestPreferenceProfile('company')).toBeNull()
  })

  it('a usage-limit error is reported as such and saves nothing', async () => {
    rateCompanies()
    const adapter = new FakeResearchAdapter(() => {
      throw new Error("You've hit your usage limit")
    })
    await expect(service(adapter).build('company')).rejects.toThrow(/E:usageLimit/)
    expect(db.latestPreferenceProfile('company')).toBeNull()
  })

  it('requires sign-in for the real adapter', async () => {
    rateCompanies()
    const codex = { startThread: () => ({}) } as unknown as Codex
    const s = new PreferenceService({
      db,
      adapter: new CodexResearchAdapter(codex, () => ({})),
      model: () => null,
      canUse: async () => false
    })
    await expect(s.build('company')).rejects.toThrow(/E:signInFirst/)
  })
})

describe('offline session guard', () => {
  it('a shell command in an offline session fails the build', async () => {
    const codex = {
      startThread: () => ({
        runStreamed: async () => ({
          events: (async function* () {
            yield {
              type: 'item.started',
              item: { id: '1', type: 'command_execution', command: 'curl x', status: 'in_progress' }
            } as unknown as ThreadEvent
          })()
        })
      })
    } as unknown as Codex
    const session = new CodexResearchAdapter(codex, () => ({})).startSession({ web: 'off' })
    await expect(session.ask('x', {}, new AbortController().signal, () => {})).rejects.toThrow(
      /E:offlineToolUsed\|command_execution/
    )
  })
})
