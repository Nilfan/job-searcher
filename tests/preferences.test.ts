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
import { searchSignals, type Preference, type StoredProfileContent } from '../src/shared/search/preferences'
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

const card = (ids: number[], over: Partial<Preference> = {}): Preference => ({
  title: 'Observability',
  conclusion: 'Prefers companies in observability',
  direction: 'more',
  aspect: 'industry',
  explanation: 'Rated high',
  supportingIds: ids,
  counterIds: [],
  confidence: 'high',
  tentative: false,
  caveats: [],
  ...over
})

const companyAnswer = (ids: number[], over: Record<string, unknown> = {}) =>
  JSON.stringify({ summary: 'Likes observability', preferences: [card(ids)], gaps: [], ...over })

const jobAnswer = (ids: number[]) =>
  JSON.stringify({
    summary: 'Likes product frontend',
    preferences: [card(ids, { title: 'Product frontend', aspect: 'frontend_tasks' })],
    gaps: []
  })

function service(adapter: FakeResearchAdapter) {
  return new PreferenceService({ db, adapter, model: () => 'test-model', canUse: async () => true })
}

/** Three described, highly rated companies (one with a note), one name-only low rating, and one unrated. */
function rateCompanies(): number[] {
  const a = db.addCompany('Acme')
  const b = db.addCompany('Beta')
  const c = db.addCompany('Gamma')
  db.addCompany('Unrated Co')
  db.setCompanyFacts(a, { product: 'Tracing', industry: 'Observability' })
  db.setCompanyFacts(b, { product: 'Metrics', industry: 'Observability' })
  db.setCompanyRating(a, 4)
  db.setCompanyNote(a, 'Great trace UI')
  db.setCompanyRating(b, 3)
  db.setCompanyRating(c, 4)
  db.setCompanyNote(c, 'Love their log search')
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
    expect(capConfidence(card([1])).confidence).toBe('low')
    expect(capConfidence(card([1, 1])).confidence).toBe('low') // the same record twice is still one
    expect(capConfidence(card([1, 2])).confidence).toBe('medium')
    expect(capConfidence(card([1, 2, 3])).confidence).toBe('high')
    expect(capConfidence(card([1, 2, 3], { confidence: 'low' })).confidence).toBe('low')
  })

  it('rejects cited ids that were not sent and cards without support', () => {
    const ids = rateCompanies()
    const { records } = db.preferenceInputs('company')
    const out = parsePreferenceOutput(
      'company',
      companyAnswer(ids, {
        preferences: [
          card([99], { title: 'A' }),
          card([], { title: 'B' }),
          card([ids[0]], { title: 'C', counterIds: [77] })
        ]
      }),
      records
    )
    expect(out.ok).toBe(false)
    if (!out.ok) {
      const text = out.errors.join('\n')
      expect(text).toContain('preferences.0.supportingIds: 99 is not one of the records')
      expect(text).toContain('preferences.1.supportingIds: cite at least one record')
      expect(text).toContain('preferences.2.counterIds: 77 is not one of the records')
    }
  })

  it('a record with only a name cannot support a preference', () => {
    rateCompanies()
    const named = db.addCompany('Nameless')
    db.setCompanyRating(named, 4)
    const { records } = db.preferenceInputs('company')
    expect(records.find((r) => r.id === named)?.onlyName).toBe(true)
    const out = parsePreferenceOutput('company', companyAnswer([named]), records)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.errors.join('\n')).toContain(`record ${named} has only a name`)
  })

  it('a rating supports only its own direction unless a note explains it', () => {
    const [a, b, c] = rateCompanies() // a: 4 + note, b: 3, c: 4 + note
    const { records } = db.preferenceInputs('company')
    // b is rated 3 without a note: it cannot support "less".
    const bad = parsePreferenceOutput(
      'company',
      companyAnswer([b], { preferences: [card([b], { direction: 'less' })] }),
      records
    )
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.join('\n')).toContain(`record ${b} is rated 3 without a note`)
    // a has a note: it may support either direction (the note says why).
    expect(
      parsePreferenceOutput(
        'company',
        companyAnswer([a], { preferences: [card([a, c], { direction: 'less' })] }),
        records
      ).ok
    ).toBe(true)
  })

  it('rejects two cards with the same title and more than ten cards', () => {
    const ids = rateCompanies()
    const { records } = db.preferenceInputs('company')
    const dup = parsePreferenceOutput(
      'company',
      companyAnswer(ids, {
        preferences: [card(ids, { title: 'Observability!' }), card(ids, { title: 'observability' })]
      }),
      records
    )
    expect(dup.ok).toBe(false)
    if (!dup.ok) expect(dup.errors.join('\n')).toContain('repeats preferences.0')
    const many = Array.from({ length: 11 }, (_, i) => card(ids, { title: `T${i}` }))
    expect(parsePreferenceOutput('company', companyAnswer(ids, { preferences: many }), records).ok).toBe(false)
  })

  it('a card on one record is tentative with low confidence; an empty list is a valid answer', () => {
    const [a] = rateCompanies()
    const { records } = db.preferenceInputs('company')
    const out = parsePreferenceOutput('company', companyAnswer([a]), records)
    expect(out.ok && out.answer.preferences[0]).toMatchObject({ tentative: true, confidence: 'low' })
    const empty = parsePreferenceOutput('company', companyAnswer([], { preferences: [] }), records)
    expect(empty.ok && empty.answer.preferences).toEqual([])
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

  it('the demo answer passes the same validation and never cites a name-only record', () => {
    const ids = rateCompanies()
    const low = db.addCompany('Food Co')
    db.setCompanyFacts(low, { industry: 'Food delivery' })
    db.setCompanyRating(low, 1)
    const nameless = db.addCompany('Nameless')
    db.setCompanyRating(nameless, 4)
    const { records } = db.preferenceInputs('company')
    const prompt = `PROFILE: company\n<<<RECORDS\n${JSON.stringify(records)}\nRECORDS>>>`
    const out = parsePreferenceOutput('company', demoPreferenceAnswer(prompt), records)
    expect(out.ok).toBe(true)
    if (out.ok) {
      expect(out.answer.preferences.map((p) => p.direction)).toEqual(['more', 'less'])
      expect(out.answer.preferences[0].supportingIds.sort()).toEqual([...ids].sort())
      expect(out.answer.preferences.flatMap((p) => p.supportingIds)).not.toContain(nameless)
    }
  })
})

describe('preference cards (Stage 3.5)', () => {
  it('saves the card format and passes cards to the search as separate signals with their basis', async () => {
    const ids = rateCompanies()
    const food = db.addCompany('Food Co')
    db.setCompanyFacts(food, { industry: 'Food delivery' })
    db.setCompanyRating(food, 1)
    const answer = companyAnswer(ids, {
      preferences: [
        card(ids),
        card([food], { title: 'Food delivery', conclusion: 'Lower the priority of food delivery', direction: 'less' })
      ]
    })
    const result = await service(new FakeResearchAdapter(() => answer)).build('company')
    if (result.status !== 'built') throw new Error('not built')
    expect(result.profile.content.format).toBe(2)
    const signals = searchSignals(db.preferenceItems('company'), result.profile.records)
    expect(signals.map((x) => [x.title, x.direction, x.tentative])).toEqual([
      ['Observability', 'more', false],
      ['Food delivery', 'less', true]
    ])
    expect(signals[0].basis.find((b) => b.id === ids[0])).toMatchObject({
      label: 'Acme',
      rating: 4,
      note: 'Great trace UI'
    })
    // A negative preference changes nothing about the blacklist.
    expect(db.getCompany(food)?.status).toBe('known')
  })

  it('when every rated company has only a name, explains it and does not call the model', async () => {
    const a = db.addCompany('Grafana')
    const b = db.addCompany('Wolt')
    db.setCompanyRating(a, 4)
    db.setCompanyRating(b, 1)
    const adapter = new FakeResearchAdapter(() => 'unused')
    const s = service(adapter)
    expect(s.state().find((x) => x.kind === 'company')).toMatchObject({ inputCount: 2, onlyNameCount: 2 })
    expect(await s.build('company')).toEqual({ status: 'insufficient', onlyNameCount: 2 })
    expect(adapter.prompts).toEqual([])
    expect(db.latestPreferenceProfile('company')).toBeNull()
    // A note explaining the rating is enough to build.
    db.setCompanyNote(b, 'Food delivery is not for me')
    expect(s.state().find((x) => x.kind === 'company')).toMatchObject({ onlyNameCount: 1 })
  })

  it('the prompt marks name-only records and asks for 1–10 separate conclusions', async () => {
    const ids = rateCompanies()
    const nameless = db.addCompany('Nameless')
    db.setCompanyRating(nameless, 2)
    const adapter = new FakeResearchAdapter(() => companyAnswer(ids))
    await service(adapter).build('company')
    const prompt = adapter.prompts[0]
    expect(prompt).toContain('"onlyName": true')
    expect(prompt).toContain('from 1 to 10 preferences')
    expect(prompt).toContain('never a ban')
  })

  it('a profile saved in the Stage 3 format stays readable and gives no search signals', () => {
    const ids = rateCompanies()
    const { records, revision } = db.preferenceInputs('company')
    const legacy = {
      kind: 'company',
      answer: {
        summary: 'old',
        industries: [
          { statement: 'x', attitude: 'attracts', supportingIds: ids, explanation: '', confidence: 'low', gaps: [] }
        ],
        products: [],
        tasks: [],
        traits: [],
        directions: [],
        gaps: []
      },
      preliminary: true,
      recordCount: 3,
      truncated: 0
    } as unknown as StoredProfileContent
    db.savePreferenceProfile({ content: legacy, records, inputRevision: revision, model: null })
    const saved = db.latestPreferenceProfile('company')
    expect(saved?.content.format).toBeUndefined()
    expect(saved && searchSignals(db.preferenceItems('company'), saved.records)).toEqual([])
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

describe('clearing a profile', () => {
  it('deletes all versions of one kind only; ratings, notes and the revision stay', async () => {
    const ids = rateCompanies()
    const { jobId } = db.upsertJob(null, makeJob(), false)
    db.setJobRating(jobId, 5)
    const s = service(
      new FakeResearchAdapter((_a, prompt) =>
        prompt.startsWith('PROFILE: job') ? jobAnswer([jobId]) : companyAnswer(ids)
      )
    )
    await s.build('company')
    await s.build('company')
    await s.build('job')
    const revision = db.feedbackRevision('company')

    expect(s.state().find((x) => x.kind === 'company')?.versionCount).toBe(2)
    expect(s.clear('company')).toEqual({ deleted: 2 })

    expect(db.latestPreferenceProfile('company')).toBeNull()
    expect(db.latestPreferenceProfile('job')?.version).toBe(1)
    expect(db.getCompany(ids[0])).toMatchObject({ rating: 4, note: 'Great trace UI' })
    expect(db.feedbackRevision('company')).toBe(revision)
    expect(s.state().find((x) => x.kind === 'company')).toMatchObject({ profile: null, stale: false, versionCount: 0 })
    // Nothing left: clearing again deletes nothing; building again starts at version 1.
    expect(s.clear('company')).toEqual({ deleted: 0 })
    await s.build('company')
    expect(db.latestPreferenceProfile('company')?.version).toBe(1)
  })

  it('a search direction that used a deleted version keeps its record but loses the link', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => companyAnswer(ids)))
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    const raw = db.client
    raw
      .prepare(
        `INSERT INTO search_directions (mode, use_company_profile, company_profile_id, use_job_profile, use_industries, created_at)
         VALUES ('custom', 1, ?, 0, 0, '2026-12-01')`
      )
      .run(built.profile.id)
    s.clear('company')
    expect({ ...raw.prepare('SELECT company_profile_id AS id FROM search_directions').get() }).toEqual({ id: null })
  })

  it('is refused while a build runs', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => companyAnswer(ids), 200))
    const run = s.build('company')
    expect(() => s.clear('job')).toThrow(/E:preferencesBusy/)
    s.cancel()
    await expect(run).rejects.toThrow(/E:cancelled/)
  })
})

describe('switching preference cards on and off', () => {
  const twoCards = (ids: number[]) =>
    companyAnswer(ids, {
      preferences: [card(ids), card(ids, { title: 'Developer tools', conclusion: 'Prefers devtools' })]
    })

  it('a switched-off card stays saved, is left out of search signals, and does not make the profile outdated', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => twoCards(ids)))
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    expect(built.profile.disabled).toEqual([])

    s.setEnabled(built.profile.id, 0, false)
    const saved = db.latestPreferenceProfile('company')!
    expect(saved.disabled).toEqual([0])
    expect(saved.content.format === 2 && saved.content.answer.preferences).toHaveLength(2)
    expect(searchSignals(db.preferenceItems('company'), saved.records).map((x) => x.title)).toEqual(['Developer tools'])
    expect(s.state().find((x) => x.kind === 'company')?.stale).toBe(false)

    s.setEnabled(built.profile.id, 0, true)
    expect(db.latestPreferenceProfile('company')!.disabled).toEqual([])
  })

  it('a rebuild keeps cards with the same title switched off', async () => {
    const ids = rateCompanies()
    let answer = twoCards(ids)
    const s = service(new FakeResearchAdapter(() => answer))
    const v1 = await s.build('company')
    if (v1.status !== 'built') throw new Error('not built')
    s.setEnabled(v1.profile.id, 1, false) // "Developer tools"
    answer = companyAnswer(ids, {
      preferences: [card(ids, { title: 'developer TOOLS!' }), card(ids, { title: 'Data platforms' })]
    })
    const v2 = await s.build('company')
    expect(v2.status === 'built' && v2.profile.disabled).toEqual([0])
    // The earlier version keeps its own choice.
    expect(
      db.client.prepare('SELECT disabled_json AS d FROM preference_profiles WHERE id = ?').get(v1.profile.id)
    ).toMatchObject({ d: '[1]' })
  })

  it('rejects unknown profiles and out-of-range cards', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => twoCards(ids)))
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    expect(() => s.setEnabled(9999, 0, false)).toThrow(/E:notFound/)
    expect(() => s.setEnabled(built.profile.id, 5, false)).toThrow(/E:badId/)
  })
})

describe('managing preferences by hand (Stage 3.7)', () => {
  const cards = (ids: number[], titles: string[]) =>
    companyAnswer(ids, { preferences: titles.map((title) => card(ids, { title, conclusion: `Prefers ${title}` })) })
  const items = (kind: 'company' | 'job' = 'company') => db.preferenceItems(kind)
  const summary = (kind: 'company' | 'job' = 'company') =>
    items(kind).map((x) => [x.origin, x.origin === 'custom' ? x.custom.text : x.card.title, x.enabled])

  it('a custom preference needs no ratings and no model call, and is passed to the search', () => {
    const adapter = new FakeResearchAdapter(() => 'unused')
    const s = service(adapter)
    const before = db.preferenceSetRevision('job')
    s.addCustom('job', '  Product teams with design ownership  ', 'more')
    s.addCustom('job', 'Agency work', 'less')
    expect(adapter.prompts).toEqual([])
    expect(db.preferenceSetRevision('job')).toBeGreaterThan(before)
    expect(db.preferenceSetRevision('company')).toBe(0)
    expect(summary('job')).toEqual([
      ['custom', 'Product teams with design ownership', true],
      ['custom', 'Agency work', true]
    ])
    expect(items('company')).toEqual([])
    expect(s.state().find((x) => x.kind === 'job')).toMatchObject({ inputCount: 0, profile: null })
    // Explicit wishes: no made-up basis or confidence.
    expect(searchSignals(items('job'), [])).toEqual([
      expect.objectContaining({ origin: 'custom', direction: 'more', confidence: null, basis: [], tentative: false }),
      expect.objectContaining({ origin: 'custom', title: 'Agency work', direction: 'less' })
    ])
  })

  it('edits, switches off and deletes a custom preference; empty or too long text is refused', () => {
    const s = service(new FakeResearchAdapter(() => 'unused'))
    s.addCustom('company', 'Developer tools', 'more')
    const id = db.customPreferences('company')[0].id
    expect(() => s.addCustom('company', '   ', 'more')).toThrow(/E:preferenceEmpty/)
    expect(() => s.updateCustom(id, '', 'more')).toThrow(/E:preferenceEmpty/)
    expect(() => s.addCustom('company', 'x'.repeat(501), 'more')).toThrow(/E:preferenceTooLong/)
    expect(() => s.updateCustom(9999, 'x', 'more')).toThrow(/E:notFound/)

    s.updateCustom(id, 'Developer tools for data teams', 'less')
    expect(db.customPreferences('company')[0]).toMatchObject({
      text: 'Developer tools for data teams',
      direction: 'less'
    })
    s.setCustomEnabled(id, false)
    expect(summary()).toEqual([['custom', 'Developer tools for data teams', false]])
    expect(searchSignals(items(), [])).toEqual([])
    s.deleteCustom(id)
    expect(items()).toEqual([])
  })

  it('at most ten entries in total, switched-off included; deleting frees a place, switching off does not', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => cards(ids, ['Observability', 'Developer tools', 'Data platforms'])))
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    for (let n = 1; n <= 7; n++) s.addCustom('company', `Own ${n}`, 'more')
    expect(items()).toHaveLength(10)
    expect(() => s.addCustom('company', 'Own 8', 'more')).toThrow(/E:preferencesFull/)

    s.setEnabled(built.profile.id, 0, false)
    s.setCustomEnabled(db.customPreferences('company')[0].id, false)
    expect(() => s.addCustom('company', 'Own 8', 'more')).toThrow(/E:preferencesFull/)

    s.dismiss(built.profile.id, 1) // "Developer tools"
    expect(
      items()
        .map((x) => (x.origin === 'generated' ? x.card.title : null))
        .filter(Boolean)
    ).toEqual(['Observability', 'Data platforms'])
    s.addCustom('company', 'Own 8', 'more')
    expect(() => s.addCustom('company', 'Own 9', 'more')).toThrow(/E:preferencesFull/)
    s.deleteCustom(db.customPreferences('company')[0].id)
    s.addCustom('company', 'Own 9', 'more')
    // The job profile has its own ten places.
    s.addCustom('job', 'Own job wish', 'more')
    // The model output of the version is not rewritten.
    const saved = db.latestPreferenceProfile('company')!
    expect(saved.content.format === 2 && saved.content.answer.preferences).toHaveLength(3)
  })

  it('a rebuild keeps custom entries and choices, fills only free places, and does not bring a deleted card back', async () => {
    const ids = rateCompanies()
    let answer = cards(ids, ['Observability', 'Developer tools', 'Data platforms'])
    const adapter = new FakeResearchAdapter(() => answer)
    const s = service(adapter)
    const v1 = await s.build('company')
    if (v1.status !== 'built') throw new Error('not built')
    s.dismiss(v1.profile.id, 1) // "Developer tools"
    s.setEnabled(v1.profile.id, 2, false) // "Data platforms"
    for (let n = 1; n <= 7; n++) s.addCustom('company', `Own ${n}`, n === 1 ? 'less' : 'more')
    s.setCustomEnabled(db.customPreferences('company')[0].id, false)

    // The model sees the free places, the user's own entries and the deleted suggestion.
    answer = cards(ids, ['Observability', 'developer tools', 'data PLATFORMS'])
    const v2 = await s.build('company')
    const prompt = adapter.prompts.at(-1)!
    expect(prompt).toContain('Return from 1 to 3 preferences')
    expect(prompt).toContain('<<<OWN')
    expect(prompt).toContain('"text": "Own 1"')
    expect(prompt).toContain('<<<DELETED')
    expect(prompt).toContain('"title": "Developer tools"')
    if (v2.status !== 'built') throw new Error('not built')
    expect(v2.trimmed).toBe(0)
    expect(summary().filter(([o]) => o === 'generated')).toEqual([
      ['generated', 'Observability', true],
      ['generated', 'data PLATFORMS', false]
    ])
    expect(summary().filter(([o]) => o === 'custom')).toHaveLength(7)
    expect(db.customPreferences('company')[0]).toMatchObject({ text: 'Own 1', enabled: false, direction: 'less' })
  })

  it('more cards than free places get one repair request', async () => {
    const ids = rateCompanies()
    let attempt = 0
    const adapter = new FakeResearchAdapter(() =>
      ++attempt === 1 ? cards(ids, ['A', 'B', 'C']) : cards(ids, ['A', 'B'])
    )
    const s = service(adapter)
    for (let n = 1; n <= 8; n++) s.addCustom('company', `Own ${n}`, 'more')
    const result = await s.build('company')
    expect(adapter.prompts).toHaveLength(2)
    expect(adapter.prompts[1]).toContain('at most 2 allowed')
    expect(
      result.status === 'built' && result.profile.content.format === 2 && result.profile.content.answer.preferences
    ).toHaveLength(2)
  })

  it('when custom entries take all ten places, the build explains it without calling the model', async () => {
    rateCompanies()
    const adapter = new FakeResearchAdapter(() => 'unused')
    const s = service(adapter)
    for (let n = 1; n <= 10; n++) s.addCustom('company', `Own ${n}`, 'more')
    expect(await s.build('company')).toEqual({ status: 'no_room' })
    expect(adapter.prompts).toEqual([])
    expect(db.latestPreferenceProfile('company')).toBeNull()
  })

  it('custom entries added during a build keep their places: the new cards are cut to fit', async () => {
    const ids = rateCompanies()
    const s = service(
      new FakeResearchAdapter(() => {
        for (let n = 1; n <= 9; n++) db.addCustomPreference('company', `Own ${n}`, 'more')
        return cards(ids, ['Observability', 'Developer tools'])
      })
    )
    const result = await s.build('company')
    expect(result.status === 'built' && result.trimmed).toBe(1)
    expect(items()).toHaveLength(10)
  })

  it('a failed build keeps custom entries and the previous version with its choices', async () => {
    const ids = rateCompanies()
    let fail = false
    const s = service(
      new FakeResearchAdapter(() => {
        if (fail) throw new Error('model is down')
        return cards(ids, ['Observability', 'Developer tools'])
      })
    )
    const v1 = await s.build('company')
    if (v1.status !== 'built') throw new Error('not built')
    s.setEnabled(v1.profile.id, 0, false)
    s.addCustom('company', 'Own', 'more')
    const before = summary()
    fail = true
    await expect(s.build('company')).rejects.toThrow()
    expect(summary()).toEqual(before)
  })

  it('profiles built before Stage 3.7 become generated entries with their checkboxes', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => cards(ids, ['Observability', 'Developer tools'])))
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    s.setEnabled(built.profile.id, 1, false)
    expect(summary()).toEqual([
      ['generated', 'Observability', true],
      ['generated', 'Developer tools', false]
    ])
  })

  it('clearing the profile keeps custom entries and forgets deleted suggestions', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => cards(ids, ['Observability'])))
    const v1 = await s.build('company')
    if (v1.status !== 'built') throw new Error('not built')
    s.dismiss(v1.profile.id, 0)
    s.addCustom('company', 'Own', 'more')
    s.clear('company')
    expect(summary()).toEqual([['custom', 'Own', true]])
    expect(db.dismissedPreferences('company')).toEqual([])
    await s.build('company')
    expect(summary()).toEqual([
      ['custom', 'Own', true],
      ['generated', 'Observability', true]
    ])
  })

  it('every change to the effective set changes its revision; ratings do not', async () => {
    const ids = rateCompanies()
    const s = service(new FakeResearchAdapter(() => cards(ids, ['Observability', 'Developer tools'])))
    const rev = () => db.preferenceSetRevision('company')
    let last = rev()
    const changed = () => {
      const now = rev()
      const moved = now !== last
      last = now
      return moved
    }
    const built = await s.build('company')
    if (built.status !== 'built') throw new Error('not built')
    expect(changed()).toBe(true)
    s.setEnabled(built.profile.id, 0, false)
    expect(changed()).toBe(true)
    s.dismiss(built.profile.id, 1)
    expect(changed()).toBe(true)
    s.addCustom('company', 'Own', 'more')
    expect(changed()).toBe(true)
    const id = db.customPreferences('company')[0].id
    s.updateCustom(id, 'Own 2', 'less')
    expect(changed()).toBe(true)
    s.setCustomEnabled(id, false)
    expect(changed()).toBe(true)
    s.deleteCustom(id)
    expect(changed()).toBe(true)
    // Manual changes do not make the generated profile outdated; a rating does, but leaves the set alone.
    expect(s.state().find((x) => x.kind === 'company')?.stale).toBe(false)
    db.setCompanyRating(ids[0], 1)
    expect(changed()).toBe(false)
    expect(s.state().find((x) => x.kind === 'company')?.stale).toBe(true)
  })
})
