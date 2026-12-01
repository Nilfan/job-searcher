import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Codex } from '@openai/codex-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { CodexChat } from '../src/main/codex-chat'
import { CompanyInfoService } from '../src/main/company-info/service'
import { AppDb } from '../src/main/db'
import { PreferenceService } from '../src/main/preferences/service'
import { Scheduler } from '../src/main/scheduler'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import type { AiActivity } from '../src/shared/ai-activity'
import type { ChatEvent } from '../src/shared/types'
import { makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-gate-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const found = JSON.stringify({
  identity: { status: 'found', matchedName: 'Acme', explanation: '', candidates: [] },
  website: 'https://acme.example',
  product: 'p',
  industry: 'i',
  productType: 't',
  description: 'd',
  stack: [],
  sources: [{ url: 'https://acme.example', usedFor: ['website', 'product', 'industry', 'productType', 'description'] }],
  unknowns: []
})

describe('the app-wide ChatGPT gate', () => {
  it('one claim at a time; release is idempotent and reported', () => {
    const seen: (AiActivity | null)[] = []
    const gate = new AiGate((a) => seen.push(a))
    const release = gate.claim('search', 'schedule')
    expect(gate.current).toMatchObject({ kind: 'search', trigger: 'schedule' })
    expect(() => gate.claim('chat')).toThrow(/E:aiBusy/)
    release()
    release()
    expect(gate.busy).toBe(false)
    expect(seen.map((a) => a?.kind ?? null)).toEqual(['search', null])
  })

  it('a running company fill blocks a preference build and a search; both work after it', async () => {
    const gate = new AiGate()
    const company = db.addCompany('Acme')
    db.setCompanyRating(company, 4)
    db.setCompanyNote(company, 'Nice')
    const fill = new CompanyInfoService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => found, 150),
      canUse: async () => true
    })
    const prefs = new PreferenceService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => JSON.stringify({ summary: 's', preferences: [], gaps: [] })),
      model: () => null,
      canUse: async () => true
    })
    const search = new SearchService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult())),
      model: () => null,
      canUse: async () => true
    })

    const running = fill.fill([company], { model: null, effort: null })
    expect(gate.current?.kind).toBe('company_info')
    await expect(prefs.build('company')).rejects.toThrow(/E:aiBusy/)
    await expect(search.run(() => {})).rejects.toThrow(/E:aiBusy/)
    expect(search.running).toBe(false) // a refused start leaves nothing claimed
    await running
    expect(gate.busy).toBe(false)
    expect((await prefs.build('company')).status).toBe('built')
    expect(gate.busy).toBe(false)
  })

  it('a failed request releases the gate', async () => {
    const gate = new AiGate()
    db.setCompanyRating(db.addCompany('Acme'), 4)
    db.setCompanyNote(1, 'x')
    const prefs = new PreferenceService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => 'not json'),
      model: () => null,
      canUse: async () => true
    })
    await expect(prefs.build('company')).rejects.toThrow(/E:schemaFailedTwice/)
    expect(gate.busy).toBe(false)
  })

  it('a fill with nothing to fill does not claim the gate', async () => {
    const gate = new AiGate()
    const release = gate.claim('chat')
    const id = db.addCompany('Done')
    db.setCompanyBasicInfo(id, {
      website: 'https://d.example',
      product: 'p',
      industry: 'i',
      productType: 't',
      description: 'd'
    })
    const fill = new CompanyInfoService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => found),
      canUse: async () => true
    })
    const state = await fill.fill([id], { model: null, effort: null })
    expect(state.items[0].state).toBe('skipped')
    release()
  })

  it('a chat message while something else runs is refused without calling Codex', async () => {
    const gate = new AiGate()
    const release = gate.claim('search')
    const codex = {
      startThread: () => {
        throw new Error('must not be called')
      }
    } as unknown as Codex
    const events: ChatEvent[] = []
    await new CodexChat({}, codex, gate).send('hi', (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', kind: 'busy', message: 'E:aiBusy' }])
    release()
  })

  it('a scheduled search is skipped while another ChatGPT request runs', () => {
    const gate = new AiGate()
    const search = new SearchService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult())),
      model: () => null,
      canUse: async () => true
    })
    // Monday 30 Nov 2026 is a planned day at 09:00 (same plan as in the schedule tests).
    let clock = new Date(2026, 10, 29, 12)
    const s = new Scheduler({
      db,
      search,
      onProgress: () => {},
      onChanged: () => {},
      now: () => clock,
      aiBusy: () => gate.busy
    })
    s.create({
      kind: 'weekly',
      dates: [],
      weekdays: [1, 4],
      time: '09:00',
      anchorDate: null,
      enabled: true,
      runIfRecent: false
    })
    const release = gate.claim('preferences')
    clock = new Date(2026, 10, 30, 9, 1)
    expect(s.tick()).toBeNull()
    expect(s.list()[0].lastResult).toBe('skipped_running')
    release()
  })
})
