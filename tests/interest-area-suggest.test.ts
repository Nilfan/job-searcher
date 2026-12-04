import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { demoAreaSuggestAnswer } from '../src/main/interest-areas/demo'
import { InterestAreaService } from '../src/main/interest-areas/service'
import { areaSuggestionJsonSchema, parseAreaSuggestions } from '../src/main/interest-areas/validate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { EMPTY_CRITERIA } from '../src/shared/search/request'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-area-suggest-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const RESUME = 'Senior Frontend Engineer. Built complex tables and data visualization for an analytics product.'
const card = (name: string, quote = 'complex tables and data visualization', examples = ['Dashboards']) => ({
  name,
  basis: `Rests on: ${quote}`,
  quote,
  examples
})
const answer = (suggestions: ReturnType<typeof card>[], missing: string[] = []) =>
  JSON.stringify({ suggestions, missing })

function service(respond: (attempt: number, prompt: string) => string, gate?: AiGate, delayMs = 0) {
  const adapter = new FakeResearchAdapter(respond, delayMs)
  return {
    adapter,
    svc: new InterestAreaService({ db, adapter, canUse: async () => true, gate, now: () => new Date(NOW) })
  }
}
const NOW = '2026-12-03T10:00:00.000Z'

describe('plan 4.2: suggestions from the profile', () => {
  it('without resume, wishes, roles or domains the model is not asked', async () => {
    db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: '  ' })
    db.saveCriteria(EMPTY_CRITERIA)
    const { adapter, svc } = service(() => answer([]))
    expect(await svc.suggest()).toEqual({ status: 'no_input' })
    expect(adapter.prompts).toHaveLength(0)
  })

  it('asks offline with the saved profile, keeps the answer waiting and saves nothing by itself', async () => {
    db.setResume('cv.txt', RESUME)
    db.saveCriteria({
      hard: { ...EMPTY_CRITERIA.hard, excludedDomains: ['Gambling'], targetRoles: ['Frontend lead'] }
    })
    db.addInterestArea({ name: 'Observability', description: '', examples: [] })
    const { adapter, svc } = service(() => answer([card('Analytics tools')]))
    expect(await svc.suggest()).toEqual({ status: 'suggested', count: 1, repeats: 0 })
    expect(adapter.sessions).toEqual([{ web: 'off' }])
    const prompt = adapter.prompts[0]
    expect(prompt).toContain(RESUME)
    expect(prompt).toContain('Frontend lead')
    expect(prompt).toContain('<<<EXCLUDED_DOMAINS\nGambling')
    expect(prompt).toContain('<<<SAVED_AREAS\nObservability')
    expect(prompt).toContain('from 0 to 5 areas')
    expect(svc.state()).toMatchObject({ running: false, at: NOW, suggestions: [card('Analytics tools')] })
    expect(db.listInterestAreas().map((a) => a.name)).toEqual(['Observability'])
  })

  it('the strict schema allows at most five suggestions and no extra fields', () => {
    const input = { resume: RESUME, wishes: '', targetRoles: [], excludedDomains: [] }
    const six = answer(['A', 'B', 'C', 'D', 'E', 'F'].map((n) => card(n)))
    expect(parseAreaSuggestions(six, input, []).ok).toBe(false)
    const extra = JSON.stringify({ suggestions: [{ ...card('A'), hiring: 'lots' }], missing: [] })
    expect(parseAreaSuggestions(extra, input, []).ok).toBe(false)
    const schema = areaSuggestionJsonSchema() as { properties: { suggestions: { maxItems: number } } }
    expect(schema.properties.suggestions.maxItems).toBe(5)
  })

  it('a basis must rest on words from the profile: a made-up quote gets one repair, then fails', async () => {
    db.setResume('cv.txt', RESUME)
    const bad = answer([card('Robotics', 'ten years of ROS experience')])
    const { adapter, svc } = service(() => bad)
    await expect(svc.suggest()).rejects.toThrow(/E:schemaFailedTwice/)
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('is not in the profile')
    expect(svc.state().suggestions).toEqual([])
  })

  it('a repaired answer is accepted; quotes are matched ignoring case and punctuation', async () => {
    db.setResume('cv.txt', RESUME)
    const { svc } = service((attempt) =>
      attempt === 0
        ? answer([card('A'), card('a')]) // repeated name
        : answer([card('Analytics tools', 'COMPLEX tables, and data-visualization')])
    )
    expect(await svc.suggest()).toMatchObject({ status: 'suggested', count: 1 })
  })

  it('repeats of saved areas (switched-off ones too) are dropped and counted, not offered', async () => {
    db.setResume('cv.txt', RESUME)
    const off = db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    db.setInterestAreaActive(off.id, false)
    const { svc } = service(() => answer([card('developer-TOOLS'), card('Analytics tools')]))
    expect(await svc.suggest()).toEqual({ status: 'suggested', count: 1, repeats: 1 })
    expect(svc.state().suggestions.map((s) => s.name)).toEqual(['Analytics tools'])
    expect(db.listInterestAreas()[0].active).toBe(false) // never switched back on
  })

  it('an empty answer is "insufficient" with what to add; nothing invented', async () => {
    db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: 'remote' })
    const { svc } = service(() => answer([], ['Describe the products you worked on']))
    expect(await svc.suggest()).toEqual({
      status: 'insufficient',
      missing: ['Describe the products you worked on']
    })
  })

  it('error and cancel keep saved areas and the earlier waiting list', async () => {
    db.setResume('cv.txt', RESUME)
    db.addInterestArea({ name: 'Mine', description: '', examples: [] })
    const first = service(() => answer([card('Analytics tools')]))
    await first.svc.suggest()
    const before = first.svc.state()

    const failing = new InterestAreaService({
      db,
      adapter: new FakeResearchAdapter(() => 'not json'),
      canUse: async () => true
    })
    await expect(failing.suggest()).rejects.toThrow(/E:schemaFailedTwice/)

    const slow = service(() => answer([card('Other')]), undefined, 1000)
    const run = slow.svc.suggest()
    slow.svc.cancel()
    await expect(run).rejects.toThrow(/E:cancelled/)
    expect(first.svc.state()).toEqual(before)
    expect(db.listInterestAreas().map((a) => a.name)).toEqual(['Mine'])
  })

  it('claims the one-request gate and refuses while another ChatGPT request runs', async () => {
    db.setResume('cv.txt', RESUME)
    const gate = new AiGate()
    const release = gate.claim('search')
    const { svc } = service(() => answer([card('Analytics tools')]), gate)
    await expect(svc.suggest()).rejects.toThrow(/E:aiBusy/)
    release()
    const seen: (string | null)[] = []
    const gate2 = new AiGate((a) => seen.push(a?.kind ?? null))
    await service(() => answer([card('Analytics tools')]), gate2).svc.suggest()
    expect(seen).toEqual(['interest_areas', null])
  })
})

describe('plan 4.3: picking suggestions', () => {
  it('only chosen suggestions are saved, as Generated and switched on; added ones stay listed, never added twice', async () => {
    db.setResume('cv.txt', RESUME)
    const { svc } = service(() => answer([card('Analytics tools'), card('Data platforms'), card('BI')]))
    await svc.suggest()
    expect(svc.pick(NOW, [0, 2, 2, 99])).toEqual({ added: 2, skipped: 0 })
    const saved = db.listInterestAreas()
    expect(saved.map((a) => [a.name, a.origin, a.active])).toEqual([
      ['Analytics tools', 'generated', true],
      ['BI', 'generated', true]
    ])
    expect(saved[0].suggestion).toEqual(card('Analytics tools'))
    // Plan 7.10: the list stays as it was (added ones are shown as added); adding one again is a skipped duplicate.
    expect(svc.state().suggestions.map((s) => s.name)).toEqual(['Analytics tools', 'Data platforms', 'BI'])
    expect(svc.pick(NOW, [0])).toEqual({ added: 0, skipped: 1 })
    expect(svc.pick(NOW, [1])).toEqual({ added: 1, skipped: 0 })
    expect(db.listInterestAreas()).toHaveLength(3)
  })

  it('a stale list is refused; a name saved meanwhile is skipped; dismiss forgets the rest', async () => {
    db.setResume('cv.txt', RESUME)
    const { svc } = service(() => answer([card('Analytics tools'), card('Data platforms')]))
    await svc.suggest()
    expect(() => svc.pick('2020-01-01T00:00:00.000Z', [0])).toThrow(/E:areaSuggestionGone/)
    db.addInterestArea({ name: 'analytics TOOLS', description: '', examples: [] })
    expect(svc.pick(NOW, [0])).toEqual({ added: 0, skipped: 1 })
    svc.dismiss()
    expect(svc.state()).toEqual({ running: false, suggestions: [], missing: [], at: null })
    expect(() => svc.pick(NOW, [0])).toThrow(/E:areaSuggestionGone/)
  })

  it('a rerun keeps saved, switched-off and edited areas, and does not offer them again', async () => {
    db.setResume('cv.txt', RESUME)
    let round = 0
    const { adapter, svc } = service(() =>
      round++ === 0 ? answer([card('Analytics tools')]) : answer([card('Analytics tools'), card('Data platforms')])
    )
    await svc.suggest()
    svc.pick(NOW, [0])
    const [a] = db.listInterestAreas()
    db.updateInterestArea(a.id, { name: 'Analytics tools', description: 'My words', examples: ['BI'] })
    db.setInterestAreaActive(a.id, false)
    expect(await svc.suggest()).toEqual({ status: 'suggested', count: 1, repeats: 1 })
    expect(adapter.prompts[1]).toContain('<<<SAVED_AREAS\nAnalytics tools')
    const [kept] = db.listInterestAreas()
    expect(kept).toMatchObject({ active: false, description: 'My words', examples: ['BI'] })
    expect(kept.editedAt).not.toBeNull()
    expect(svc.state().suggestions.map((s) => s.name)).toEqual(['Data platforms'])
  })
})

describe('demo answer', () => {
  it('passes the app checks and never repeats saved areas', async () => {
    db.setResume('cv.txt', RESUME)
    db.addInterestArea({ name: 'DEMO: Observability', description: '', examples: [] })
    const { svc } = service((_a, prompt) => demoAreaSuggestAnswer(prompt))
    expect(await svc.suggest()).toEqual({ status: 'suggested', count: 2, repeats: 0 })
    expect(svc.state().suggestions.every((s) => s.name.startsWith('DEMO'))).toBe(true)
  })
})
