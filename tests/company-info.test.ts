import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { demoCompanyInfoAnswer } from '../src/main/company-info/demo'
import { CompanyInfoService } from '../src/main/company-info/service'
import { parseCompanyInfoOutput } from '../src/main/company-info/validate'
import { FakeResearchAdapter, sessionThreadOptions } from '../src/main/search/adapters'
import { companyCompleteness } from '../src/shared/search/company-info'
import { companyFillStatus, needsClarification } from '../src/shared/search/company-info-constants'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-cinfo-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const SRC = 'https://acme.example/about'
const found = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    identity: { status: 'found', matchedName: 'Acme', explanation: 'Official site', candidates: [] },
    website: 'https://acme.example',
    product: 'Tracing',
    industry: 'Observability',
    productType: 'SaaS',
    description: 'Acme makes tracing for backend teams. It shows where requests slow down.',
    stack: [],
    sources: [{ url: SRC, usedFor: ['website', 'product', 'industry', 'productType', 'description'] }],
    unknowns: ['stack'],
    ...over
  })

function service(adapter: FakeResearchAdapter, timeoutMs?: number) {
  return new CompanyInfoService({ db, adapter, canUse: async () => true, timeoutMs })
}

describe('completeness', () => {
  it('is computed from the stored fields only', () => {
    const base = { website: null, product: null, industry: null, productType: null, description: null }
    expect(companyCompleteness(base)).toBe('empty')
    expect(companyCompleteness({ ...base, product: 'x' })).toBe('partial')
    expect(
      companyCompleteness({ website: 'https://a', product: 'p', industry: 'i', productType: 't', description: 'd' })
    ).toBe('basic')
  })
})

describe('validation of a lookup', () => {
  it('requires a source for every filled field and evidence for every stack entry', () => {
    const out = parseCompanyInfoOutput(
      found({ sources: [{ url: SRC, usedFor: ['website'] }], stack: [{ name: 'Go', evidence: [] }] })
    )
    expect(out.ok).toBe(false)
    if (!out.ok) {
      const text = out.errors.join('\n')
      expect(text).toContain('product: no source')
      expect(text).toContain('stack.0: no evidence')
    }
  })

  it('rejects non-http URLs and keeps nothing but candidates for an ambiguous name', () => {
    expect(parseCompanyInfoOutput(found({ website: 'javascript:alert(1)' })).ok).toBe(false)
    const amb = parseCompanyInfoOutput(
      found({
        identity: {
          status: 'ambiguous',
          matchedName: null,
          explanation: 'Two companies',
          candidates: [{ name: 'A', website: null, note: '' }]
        }
      })
    )
    expect(amb.ok && amb.answer.product).toBeNull()
    expect(amb.ok && amb.answer.identity.candidates).toHaveLength(1)
  })
})

describe('filling basic information', () => {
  it('researches only selected companies with missing fields; complete ones are skipped', async () => {
    const empty = db.addCompany('Acme')
    const partial = db.addCompany('Beta')
    db.setCompanyBasicInfo(partial, { product: 'Metrics' })
    const full = db.addCompany('Gamma')
    db.setCompanyBasicInfo(full, {
      website: 'https://g.example',
      product: 'p',
      industry: 'i',
      productType: 't',
      description: 'd'
    })
    db.addCompany('Not selected')
    const adapter = new FakeResearchAdapter(() => found())
    const s = service(adapter)

    expect(s.plan([empty, partial, full]).skipped.map((x) => x.id)).toEqual([full])
    const state = await s.fill([empty, partial, full], { model: 'light-model', effort: 'low' })

    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.sessions.every((x) => x.web === 'live' && x.model === 'light-model' && x.effort === 'low')).toBe(
      true
    )
    expect(state.items.find((i) => i.id === full)?.state).toBe('skipped')
    expect(state.items.find((i) => i.id === empty)?.state).toBe('filled')
    expect(db.getCompany(empty)).toMatchObject({ product: 'Tracing', description: expect.stringContaining('tracing') })
    // A field that was there is not overwritten.
    expect(db.getCompany(partial)?.product).toBe('Metrics')
    const facts = db.getCompany(empty)!.facts
    expect(facts.sources.map((x) => x.url)).toEqual([SRC])
    expect(facts.fieldSources.find((x) => x.field === 'product')).toMatchObject({ urls: [SRC], origin: 'research' })
  })

  it('all selected complete: explains it without a model call', async () => {
    const full = db.addCompany('Gamma')
    db.setCompanyBasicInfo(full, {
      website: 'https://g.example',
      product: 'p',
      industry: 'i',
      productType: 't',
      description: 'd'
    })
    const adapter = new FakeResearchAdapter(() => found())
    const state = await service(adapter).fill([full], { model: null, effort: null })
    expect(adapter.sessions).toEqual([])
    expect(state.items.map((i) => i.state)).toEqual(['skipped'])
  })

  it('an ambiguous name needs clarification: nothing is filled and no company is picked', async () => {
    const id = db.addCompany('Mercury')
    const answer = JSON.stringify({
      identity: {
        status: 'ambiguous',
        matchedName: null,
        explanation: 'A bank and a dev tool',
        candidates: [
          { name: 'Mercury (bank)', website: 'https://mercury.com', note: 'banking' },
          { name: 'Mercury (devtool)', website: null, note: 'dev tool' }
        ]
      },
      website: null,
      product: null,
      industry: null,
      productType: null,
      description: null,
      stack: [],
      sources: [],
      unknowns: []
    })
    const state = await service(new FakeResearchAdapter(() => answer)).fill([id], { model: null, effort: null })
    expect(state.items[0].state).toBe('needs_clarification')
    const c = db.getCompany(id)!
    expect(companyCompleteness(c)).toBe('empty')
    expect(c.lastFill?.outcome).toBe('needs_clarification')
    expect(c.lastFill?.candidates.map((x) => x.name)).toEqual(['Mercury (bank)', 'Mercury (devtool)'])
  })

  // Plan 7.17: "Needs clarification" instead of "Empty", the pick of one organisation, and later lookups.
  it('shows "needs clarification" until the user picks one candidate, then counts the stored fields', async () => {
    const id = db.addCompany('Mercury')
    db.setCompanyRating(id, 3)
    db.setCompanyNote(id, 'my note')
    db.setCompanyListStatusById(id, 'interview')
    const ambiguous = JSON.stringify({
      identity: {
        status: 'ambiguous',
        matchedName: null,
        explanation: 'A bank and a dev tool',
        candidates: [
          { name: 'Mercury (bank)', website: 'https://mercury.com', note: 'banking' },
          { name: 'Mercury (devtool)', website: 'https://mercury.dev', note: 'dev tool' }
        ]
      },
      website: null,
      product: null,
      industry: null,
      productType: null,
      description: null,
      stack: [],
      sources: [],
      unknowns: []
    })
    let answer = ambiguous
    const adapter = new FakeResearchAdapter(() => answer)
    await service(adapter).fill([id], { model: null, effort: null })
    let c = db.getCompany(id)!
    expect(companyFillStatus(c)).toBe('needs_clarification')
    expect(companyCompleteness(c)).toBe('empty')

    expect(() => db.chooseCompanyCandidate(id, 5)).toThrow()
    db.chooseCompanyCandidate(id, 1)
    c = db.getCompany(id)!
    expect(needsClarification(c)).toBe(false)
    // Only the picked organisation is kept: its website, nothing of the other one.
    expect(c.website).toBe('https://mercury.dev')
    expect(c.facts.identity).toMatchObject({ name: 'Mercury (devtool)', website: 'https://mercury.dev' })
    expect(c.facts.fieldSources).toEqual([{ field: 'website', urls: [], origin: 'user' }])
    expect(JSON.stringify({ ...c, lastFill: null })).not.toContain('mercury.com')
    // A website alone is not basic information.
    expect(companyFillStatus(c)).toBe('partial')
    expect(c).toMatchObject({ rating: 3, note: 'my note', status: 'interview' })
    // Nothing left to pick.
    expect(() => db.chooseCompanyCandidate(id, 0)).toThrow()

    // The next lookup researches the picked organisation only.
    answer = found({ website: 'https://mercury.dev' })
    await service(adapter).fill([id], { model: null, effort: null })
    expect(adapter.prompts.at(-1)).toContain('"chosenIdentity"')
    expect(adapter.prompts.at(-1)).toContain('Mercury (devtool)')
    expect(companyFillStatus(db.getCompany(id)!)).toBe('basic')

    // A new ambiguous answer after the pick needs clarification again.
    answer = ambiguous
    await new Promise((r) => setTimeout(r, 5))
    await service(adapter).fill([id], { model: null, effort: null }, true)
    expect(needsClarification(db.getCompany(id)!)).toBe(true)
  })

  it('a value typed in during the lookup wins over the answer', async () => {
    const id = db.addCompany('Acme')
    const adapter = new FakeResearchAdapter(() => {
      db.setCompanyBasicInfo(id, { product: 'My own words' })
      return found()
    })
    await service(adapter).fill([id], { model: null, effort: null })
    expect(db.getCompany(id)!.product).toBe('My own words')
    expect(db.getCompany(id)!.industry).toBe('Observability')
  })

  it('stack is saved only with evidence; a missing stack does not block basic information', async () => {
    const id = db.addCompany('Acme')
    const ev = [{ url: 'https://acme.example/blog', quote: 'we write our backend in Go' }]
    await service(new FakeResearchAdapter(() => found())).fill([id], { model: null, effort: null })
    expect(companyCompleteness(db.getCompany(id)!)).toBe('basic')
    expect(db.getCompany(id)!.facts.stack).toEqual([])
    // A later fill of an already complete company does not run.
    const again = new FakeResearchAdapter(() => found({ stack: [{ name: 'Go', evidence: ev }] }))
    await service(again).fill([id], { model: null, effort: null })
    expect(again.sessions).toEqual([])
  })

  it('an error keeps the companies already saved, and the error is apart from completeness', async () => {
    const a = db.addCompany('Acme')
    const b = db.addCompany('Broken')
    const adapter = new FakeResearchAdapter((_n, prompt) => {
      if (prompt.includes('"name": "Broken"')) throw new Error('network down')
      return found()
    })
    const state = await service(adapter).fill([a, b], { model: null, effort: null })
    expect(state.items.find((i) => i.id === a)?.state).toBe('filled')
    expect(state.items.find((i) => i.id === b)?.state).toBe('error')
    expect(companyCompleteness(db.getCompany(a)!)).toBe('basic')
    expect(db.getCompany(b)!.lastFill?.outcome).toBe('error')
    expect(companyCompleteness(db.getCompany(b)!)).toBe('empty')
  })

  it('a usage limit stops the run; companies not reached stay as they were', async () => {
    const ids = ['A', 'B', 'C', 'D'].map((n) => db.addCompany(n))
    const adapter = new FakeResearchAdapter(() => {
      throw new Error("You've hit your usage limit")
    })
    const state = await service(adapter).fill(ids, { model: null, effort: null })
    expect(adapter.prompts.length).toBeLessThanOrEqual(2)
    expect(state.items.filter((i) => i.state === 'error').length).toBeGreaterThan(0)
    expect(state.items.filter((i) => i.state === 'cancelled').length).toBeGreaterThan(0)
    expect(state.running).toBe(false)
  })

  it('cancel keeps saved results and marks the rest cancelled; busy while running', async () => {
    const ids = ['A', 'B', 'C'].map((n) => db.addCompany(n))
    const s = service(new FakeResearchAdapter(() => found(), 150))
    const run = s.fill(ids, { model: null, effort: null })
    await new Promise((r) => setTimeout(r, 200)) // first two finish
    await expect(s.fill(ids, { model: null, effort: null })).rejects.toThrow(/E:companyInfoBusy/)
    s.cancel()
    const state = await run
    expect(state.items.filter((i) => i.state === 'filled')).toHaveLength(2)
    expect(state.items.filter((i) => i.state === 'cancelled')).toHaveLength(1)
    expect(state.items.filter((i) => i.state === 'filled').every((i) => db.getCompany(i.id)!.product)).toBe(true)
  })

  it('filling a rated company makes the company profile outdated; an unrated one does not', async () => {
    const rated = db.addCompany('Rated')
    db.setCompanyRating(rated, 4)
    const before = db.feedbackRevision('company')
    const unrated = db.addCompany('Unrated')
    await service(new FakeResearchAdapter(() => found())).fill([unrated], { model: null, effort: null })
    expect(db.feedbackRevision('company')).toBe(before)
    await service(new FakeResearchAdapter(() => found())).fill([rated], { model: null, effort: null })
    expect(db.feedbackRevision('company')).toBeGreaterThan(before)
    // The preference input now carries the facts: the company is no longer name-only.
    const input = db.preferenceInputs('company').records.find((r) => r.id === rated)
    expect(input).toMatchObject({ onlyName: false, description: expect.any(String) })
  })

  it('does not create duplicate companies or sources on a repeated run', async () => {
    const id = db.addCompany('Acme')
    db.setCompanyBasicInfo(id, { product: 'x' })
    await service(new FakeResearchAdapter(() => found())).fill([id], { model: null, effort: null })
    db.setCompanyBasicInfo(id, { description: '' }) // the user clears one field
    await service(new FakeResearchAdapter(() => found())).fill([id], { model: null, effort: null })
    expect(db.listCompanyRecords()).toHaveLength(1)
    expect(db.getCompany(id)!.facts.sources).toHaveLength(1)
  })
})

describe('manual edit and session options', () => {
  it("a manual edit marks the field as the user's and refuses a non-http website", () => {
    const id = db.addCompany('Acme')
    db.setCompanyBasicInfo(id, { description: '  My  words ' })
    expect(db.getCompany(id)!.description).toBe('My words')
    expect(db.getCompany(id)!.facts.fieldSources).toEqual([{ field: 'description', urls: [], origin: 'user' }])
    expect(() => db.setCompanyBasicInfo(id, { website: 'ftp://x' })).toThrow(/E:badUrl/)
  })

  it('a session model replaces the app model and effort together; offline still wins', () => {
    const base = { model: 'big', modelReasoningEffort: 'high' as const, webSearchMode: 'live' as const }
    expect(sessionThreadOptions(base, { web: 'live', model: 'light', effort: 'low' })).toMatchObject({
      model: 'light',
      modelReasoningEffort: 'low'
    })
    expect(sessionThreadOptions(base, { web: 'live', model: 'light' }).modelReasoningEffort).toBeUndefined()
    expect(sessionThreadOptions(base, { web: 'off', model: 'light' })).toMatchObject({ webSearchMode: 'disabled' })
  })

  it('the demo answer passes validation for found, ambiguous and unknown names', () => {
    for (const name of ['Acme', 'Ambiguous Co', 'Unknown Ltd'])
      expect(parseCompanyInfoOutput(demoCompanyInfoAnswer(`"name": "${name}"`)).ok).toBe(true)
  })
})

describe('update existing information (Stage 3.6 follow-up)', () => {
  const OLD = {
    website: 'https://old.example',
    product: 'Old product',
    industry: 'Old industry',
    productType: 'Old type',
    description: 'My own description.'
  }
  const NEW_SRC = 'https://acme.example/product'
  const ev = (quote: string) => [{ url: 'https://acme.example/blog', quote }]
  const run = (s: CompanyInfoService, ids: number[], update: boolean) =>
    s.fill(ids, { model: null, effort: null }, update)

  /** A complete company with a note, a rating, a list status and a stack. */
  function complete(name = 'Acme'): number {
    const id = db.addCompany(name)
    db.setCompanyBasicInfo(id, OLD)
    db.setCompanyFacts(id, {
      facts: { ...db.getCompany(id)!.facts, stack: [{ name: 'PHP', confirmed: true, evidence: [] }] }
    })
    db.setCompanyRating(id, 4)
    db.setCompanyNote(id, 'Liked the team')
    db.setCompanyListStatusById(id, 'known')
    return id
  }

  it('the plan is recounted for the mode: off skips complete companies, on researches every selected one', () => {
    const full = complete()
    const empty = db.addCompany('Beta')
    const s = service(new FakeResearchAdapter(() => found()))
    expect(s.plan([full, empty])).toMatchObject({
      updateExisting: false,
      targets: [{ id: empty }],
      skipped: [{ id: full }]
    })
    const on = s.plan([full, empty], true)
    expect(on.updateExisting).toBe(true)
    expect(on.skipped).toEqual([])
    expect(on.targets.map((x) => [x.id, x.missing.length])).toEqual([
      [full, 0],
      [empty, 5]
    ])
  })

  it('off: complete companies are skipped and nothing is replaced (unchanged behaviour)', async () => {
    const full = complete()
    const adapter = new FakeResearchAdapter(() => found())
    const state = await run(service(adapter), [full], false)
    expect(adapter.sessions).toEqual([])
    expect(state).toMatchObject({ updateExisting: false, items: [{ state: 'skipped' }] })
    expect(db.getCompany(full)).toMatchObject(OLD)
  })

  it('on: replaces basic fields (also text typed by the user) and stack, with sources; keeps notes, ratings and statuses', async () => {
    const full = complete()
    const revision = db.feedbackRevision('company')
    const answer = found({
      stack: [{ name: 'Go', evidence: ev('our backend is written in Go') }],
      sources: [
        { url: NEW_SRC, usedFor: ['website', 'product', 'industry', 'productType', 'description'] },
        { url: 'https://acme.example/blog', usedFor: ['stack'] }
      ]
    })
    const adapter = new FakeResearchAdapter(() => answer)
    const state = await run(service(adapter), [full], true)
    expect(adapter.prompts[0]).toContain('Update mode: check EVERY field')
    expect(state).toMatchObject({ updateExisting: true, items: [{ state: 'filled', kept: [] }] })
    const c = db.getCompany(full)!
    expect(c).toMatchObject({
      website: 'https://acme.example',
      product: 'Tracing',
      description: expect.stringContaining('tracing'),
      rating: 4,
      note: 'Liked the team',
      status: 'known'
    })
    expect(c.facts.stack.map((x) => x.name)).toEqual(['Go'])
    expect(c.facts.fieldSources.find((x) => x.field === 'description')).toMatchObject({
      urls: [NEW_SRC],
      origin: 'research'
    })
    expect(c.facts.sources.map((x) => x.url)).toEqual(expect.arrayContaining([NEW_SRC]))
    // Significant facts of a rated company changed: its profile becomes outdated.
    expect(db.feedbackRevision('company')).toBeGreaterThan(revision)
  })

  it('on: a null value or an empty stack keeps what is there; nothing new leaves the revision alone', async () => {
    const full = complete()
    const revision = db.feedbackRevision('company')
    const answer = found({
      ...OLD,
      description: null,
      stack: [],
      sources: [{ url: NEW_SRC, usedFor: ['website', 'product', 'industry', 'productType'] }],
      unknowns: ['description', 'stack']
    })
    const state = await run(service(new FakeResearchAdapter(() => answer)), [full], true)
    expect(state.items[0].state).toBe('filled')
    const c = db.getCompany(full)!
    expect(c).toMatchObject(OLD)
    expect(c.facts.stack.map((x) => x.name)).toEqual(['PHP'])
    // The user's own description keeps its origin; confirmed fields get their source.
    expect(c.facts.fieldSources.find((x) => x.field === 'description')?.origin).toBe('user')
    expect(c.facts.fieldSources.find((x) => x.field === 'product')).toMatchObject({
      origin: 'research',
      urls: [NEW_SRC]
    })
    expect(db.feedbackRevision('company')).toBe(revision)
  })

  it('on: ambiguous, not found, error and cancel never empty known fields', async () => {
    const ids = ['Ambig', 'Gone', 'Broken'].map((n) => complete(n))
    const blank = { website: null, product: null, industry: null, productType: null, description: null }
    const adapter = new FakeResearchAdapter((_n, prompt) => {
      if (prompt.includes('"name": "Broken"')) throw new Error('network down')
      const status = prompt.includes('"name": "Ambig"') ? 'ambiguous' : 'not_found'
      return found({
        identity: {
          status,
          matchedName: null,
          explanation: 'unclear',
          candidates: status === 'ambiguous' ? [{ name: 'Ambig A', website: null, note: 'one of two' }] : []
        },
        ...blank,
        sources: []
      })
    })
    const state = await run(service(adapter), ids, true)
    expect(state.items.map((i) => i.state)).toEqual(['needs_clarification', 'not_found', 'error'])
    for (const id of ids) {
      expect(db.getCompany(id)).toMatchObject({ ...OLD, rating: 4, note: 'Liked the team' })
      expect(db.getCompany(id)!.facts.stack.map((x) => x.name)).toEqual(['PHP'])
    }

    const slow = complete('Slow')
    const s = service(new FakeResearchAdapter(() => found(), 150))
    const pending = run(s, [slow], true)
    await new Promise((r) => setTimeout(r, 20))
    s.cancel()
    expect((await pending).items[0].state).toBe('cancelled')
    expect(db.getCompany(slow)).toMatchObject(OLD)
  })

  it('on: a field the user changes during the lookup is kept and reported; the others are replaced', async () => {
    const full = complete()
    const adapter = new FakeResearchAdapter(() => {
      db.setCompanyBasicInfo(full, { description: 'Edited while it ran.' })
      db.setCompanyFacts(full, {
        facts: { ...db.getCompany(full)!.facts, stack: [{ name: 'Rust', confirmed: true, evidence: [] }] }
      })
      return found({ stack: [{ name: 'Go', evidence: ev('Go everywhere') }] })
    })
    const state = await run(service(adapter), [full], true)
    expect(state.items[0].kept).toEqual(['description', 'stack'])
    const c = db.getCompany(full)!
    expect(c.description).toBe('Edited while it ran.')
    expect(c.facts.stack.map((x) => x.name)).toEqual(['Rust'])
    expect(c.product).toBe('Tracing')
  })

  it('the mode is not remembered: the next run without it fills only gaps again', async () => {
    const full = complete()
    const s = service(new FakeResearchAdapter(() => found()))
    await run(s, [full], true)
    db.setCompanyBasicInfo(full, { product: 'Mine again' })
    const adapter = new FakeResearchAdapter(() => found())
    await run(service(adapter), [full], false)
    expect(adapter.sessions).toEqual([])
    expect(db.getCompany(full)!.product).toBe('Mine again')
  })
})
