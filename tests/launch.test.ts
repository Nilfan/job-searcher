import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { PreferenceService } from '../src/main/preferences/service'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { DirectionService, buildDirectionPrompt } from '../src/main/search/directions'
import { normalizeLaunchParams, saveLaunchBlock } from '../src/main/search/launch'
import { SearchService } from '../src/main/search/service'
import { DEFAULT_MAX_JOBS, directionInputs, launchChanges, type LaunchParams } from '../src/shared/search/launch'
import { EMPTY_CRITERIA } from '../src/shared/search/request'
import { makeJob, makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-launch-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer. React, TypeScript, data visualization.')
  db.savePreferences({ countries: ['DE'], minSalary: 90000, currency: 'EUR', wishes: 'Product teams' })
  db.saveCriteria({
    hard: {
      ...EMPTY_CRITERIA.hard,
      targetRoles: ['Senior Frontend Engineer'],
      excludedDomains: ['Gambling'],
      excludedCompanyCountries: ['UA']
    }
  })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const ACME = makeJob({ company: 'Acme', url: 'https://jobs.ashbyhq.com/acme/1', atsJobId: 'acme-1' })

function service(jobs = [ACME]) {
  const adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult(jobs)))
  return {
    adapter,
    s: new SearchService({
      db,
      adapter,
      model: () => 'app-model',
      effort: () => 'medium',
      canUse: async () => true,
      language: () => 'en'
    })
  }
}
const clone = (p: LaunchParams): LaunchParams => structuredClone(p)

/** A built company profile with one generated card, plus one own preference. */
async function withPreferences() {
  const a = db.addCompany('Tracer')
  const b = db.addCompany('Metrix')
  db.setCompanyFacts(a, { product: 'Tracing', industry: 'Observability' })
  db.setCompanyFacts(b, { product: 'Metrics', industry: 'Observability' })
  db.setCompanyRating(a, 4)
  db.setCompanyRating(b, 4)
  const card = {
    title: 'Observability',
    conclusion: 'Prefers companies in observability',
    direction: 'more',
    aspect: 'industry',
    explanation: 'Two highly rated observability companies',
    supportingIds: [a, b],
    counterIds: [],
    confidence: 'high',
    tentative: false,
    caveats: []
  }
  const adapter = new FakeResearchAdapter(() => JSON.stringify({ summary: 's', preferences: [card], gaps: [] }))
  await new PreferenceService({ db, adapter, model: () => null, canUse: async () => true }).build('company')
  db.addCustomPreference('company', 'Small teams', 'more')
}

describe('Stage 5: saved parameters', () => {
  it('come from the database only, with the default job limit of 5', async () => {
    await withPreferences()
    db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    const { s } = service()
    const p = s.launchState().saved
    expect(p).toMatchObject({
      maxJobs: DEFAULT_MAX_JOBS,
      countries: ['DE'],
      minSalary: 90000,
      wishes: 'Product teams',
      model: 'app-model',
      effort: 'medium',
      language: 'en',
      direction: { mode: 'auto', text: '' }
    })
    expect(p.resume).toMatchObject({ fileName: 'cv.txt' })
    expect(p.resume).not.toHaveProperty('include')
    expect(p.companyPreferences.items.map((x) => [x.origin, x.text])).toEqual([
      ['custom', 'Small teams'],
      ['generated', 'Prefers companies in observability']
    ])
    expect(p.areas.items.map((a) => a.name)).toEqual(['Developer tools'])
    const prompt = s.buildPrompt()
    expect(prompt).toContain('Job limit: 5')
    expect(prompt).toContain('Prefers companies in observability')
    expect(prompt).toContain('Developer tools')
    expect(prompt).toContain('Direction of this run: automatic')
  })
})

describe('Stage 5: a draft for one run', () => {
  it('the prompt and the run use the edits; the saved settings stay as they were', async () => {
    await withPreferences()
    const { s, adapter } = service()
    const { saved, fingerprint } = s.launchState()
    const d = clone(saved)
    d.maxJobs = 2
    d.resume!.text = 'Edited for this run: Vue and charts.'
    d.countries = ['PL']
    d.minSalary = 70000
    d.criteria.hard.excludedDomains = [] // rule removed for this run
    d.criteria.hard.targetRoles = ['Senior Frontend Engineer', 'Product Engineer'] // a target role added for this run
    d.companyPreferences.items[0].enabled = false // own preference off
    d.companyPreferences.items[1].text = 'Observability and tracing products' // generated text edited
    d.jobPreferences.items.push({
      key: 'r:new',
      origin: 'run',
      title: 'Remote-first',
      text: 'Remote-first teams',
      direction: 'more',
      enabled: true,
      saved: null,
      basis: null,
      tentative: false
    })
    d.direction = { mode: 'custom', text: 'Tracing UIs', options: [], picked: [], optionsFor: null }
    d.model = 'run-model'
    d.effort = 'high'

    const preview = await s.preview(d, fingerprint)
    expect(preview.savedChanged).toBe(false)
    const prompt = preview.prompt
    expect(prompt).toContain('Edited for this run: Vue and charts.')
    expect(prompt).not.toContain('data visualization')
    expect(prompt).toContain('Poland')
    expect(prompt).toContain('70000 EUR')
    expect(prompt).not.toContain('Excluded product domains')
    expect(prompt).toContain('must match at least one of: Senior Frontend Engineer; Product Engineer')
    expect(prompt).not.toContain('Small teams')
    expect(prompt).toContain('Observability and tracing products')
    expect(prompt).toContain('"origin": "user"') // the edited model text is not passed off as model output
    expect(prompt).toContain('Remote-first teams')
    expect(prompt).toContain('<<<DIRECTION\nTracing UIs')
    expect(prompt).toContain('Job limit: 2')

    const changes = launchChanges(saved, preview.params).map((c) => c.kind)
    expect(changes).toEqual(
      expect.arrayContaining([
        'maxJobs',
        'model',
        'resumeEdited',
        'countries',
        'salary',
        'ruleRemoved',
        'ruleAdded',
        'prefOff',
        'prefEdited',
        'prefAdded'
      ])
    )

    const run = await s.run(() => {}, 'manual', preview.id)
    // Plan 8.2: the session also names the run's account.
    expect(adapter.sessions).toEqual([{ web: 'live', model: 'run-model', effort: 'high', provider: 'openai' }])
    expect(run.model).toBe('run-model')
    expect(run.prompt).toBe(prompt)
    expect(run.launch).toMatchObject({ maxJobs: 2, mode: 'custom', direction: 'Tracing UIs', model: 'run-model' })
    expect(run.launch!.changes.some((c) => c.kind === 'ruleRemoved' && c.detail.includes('Gambling'))).toBe(true)

    // Nothing was saved.
    expect(db.getResume()?.text).toContain('data visualization')
    expect(db.getProfile().preferences).toMatchObject({ countries: ['DE'], minSalary: 90000 })
    expect(db.getCriteria().hard.excludedDomains).toEqual(['Gambling'])
    expect(db.customPreferences('company')[0]).toMatchObject({ text: 'Small teams', enabled: true })
    expect(db.customPreferences('job')).toEqual([])
    // The next run's history lists this direction.
    expect(s.launchState().saved.history.items[0]).toMatchObject({ mode: 'custom', text: 'Tracing UIs' })
  })

  it('a ban lifted for one run lets the job through; the next run uses the saved blacklist again', async () => {
    db.setCompanyListStatus('Acme', 'rejected')
    const { s } = service()
    const { saved, fingerprint } = s.launchState()
    const d = clone(saved)
    d.companies = d.companies.map((c) => (c.name === 'Acme' ? { ...c, excluded: false } : c))
    const preview = await s.preview(d, fingerprint)
    expect(preview.prompt).toMatch(/"name": "Acme",\s+"status": "known"/)
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(run.jobs.map((j) => j.company)).toEqual(['Acme'])
    expect(db.companyStatus('Acme')).toBe('rejected') // the status itself is not changed

    db.clearJobs()
    const next = await s.run(() => {}, 'manual', (await s.preview()).id)
    expect(next.jobs).toEqual([])
    expect(next.rejected[0]).toMatchObject({ company: 'Acme', reason: 'company_on_list' })
  })

  it('a company excluded for one run is dropped by the app, whatever the model says', async () => {
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.companies.push({ name: 'Acme', status: 'known', ambiguousName: false, excluded: true, addedForRun: true })
    const preview = await s.preview(d)
    expect(preview.prompt).toMatch(/"name": "Acme",\s+"status": "excluded"/)
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(run.jobs).toEqual([])
    expect(run.rejected[0]).toMatchObject({ company: 'Acme', reason: 'company_on_list' })
    expect(db.listCompanyRecords().find((c) => c.name === 'Acme')?.status).not.toBe('excluded')
  })

  it('stored roles may be left out of the prompt; duplicates are still caught against the database', async () => {
    const { s } = service()
    await s.run(() => {}, 'manual', (await s.preview()).id)
    const d = clone(s.launchState().saved)
    d.seenJobs.include = false
    const preview = await s.preview(d)
    expect(preview.prompt).not.toContain('https://jobs.ashbyhq.com/acme/1')
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(run.jobs[0]).toMatchObject({ company: 'Acme', change: 'seen' })
  })

  it('refuses drafts that cannot run, with readable errors', async () => {
    const { s } = service()
    const base = s.launchState().saved
    const bad = (patch: (d: LaunchParams) => void) => {
      const d = clone(base)
      patch(d)
      return s.preview(d)
    }
    await expect(bad((d) => (d.maxJobs = 0))).rejects.toThrow(/E:badMaxJobs/)
    await expect(bad((d) => (d.maxJobs = 2.5))).rejects.toThrow(/E:badMaxJobs/)
    await expect(bad((d) => (d.countries = []))).rejects.toThrow(/E:needCountry/)
    // Plan 7.11: the resume is required in every run; wishes alone are not enough.
    await expect(bad((d) => (d.resume!.text = ''))).rejects.toThrow(/E:resumeEmpty/)
    await expect(bad((d) => (d.resume!.text = '  \n\t '))).rejects.toThrow(/E:resumeEmpty/)
    await expect(bad((d) => (d.resume = null))).rejects.toThrow(/E:needResume$/)
    // The old way to leave it out is refused, not ignored.
    await expect(bad((d) => Object.assign(d.resume!, { include: false }))).rejects.toThrow(/E:resumeRequired/)
    await expect(bad((d) => (d.direction.mode = 'custom'))).rejects.toThrow(/E:directionEmpty/)
    await expect(bad((d) => (d.direction.mode = 'choose'))).rejects.toThrow(/E:directionNotPicked/)
  })

  it('plan 7.11: the resume text edited for the run is what the prompt gets; the saved resume stays', async () => {
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.resume!.text = '  Edited: Angular and maps.  '
    const preview = await s.preview(d)
    expect(preview.prompt).toContain('<<<RESUME\nEdited: Angular and maps.\nRESUME>>>')
    expect(preview.prompt).not.toContain('data visualization')
    expect(db.getResume()?.text).toContain('data visualization')
  })

  it('plan 7.11: the start checks the confirmed snapshot again, not only the preview', async () => {
    const { s, adapter } = service()
    const preview = await s.preview()
    // A snapshot that lost its resume text after the check (e.g. a crafted or stale one) does not start.
    ;(s as unknown as { preview_: { params: LaunchParams } }).preview_.params.resume!.text = ' '
    await expect(s.run(() => {}, 'manual', preview.id)).rejects.toThrow(/E:resumeEmpty/)
    expect(adapter.prompts).toHaveLength(0)
  })

  it('a scheduled run uses the saved settings, never a dialog draft', async () => {
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.maxJobs = 1
    await s.preview(d)
    const run = await s.run(() => {}, 'schedule')
    expect(run.prompt).toContain('Job limit: 5')
    expect(run.launch).toMatchObject({ maxJobs: 5, changes: [] })
  })
})

describe('Stage 5: save a block to the settings', () => {
  it('writes only the chosen block; generated texts are never rewritten', async () => {
    await withPreferences()
    db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.countries = ['PL']
    d.criteria.hard.excludedDomains = []
    d.companyPreferences.items[0].text = 'Small product teams'
    d.companyPreferences.items[1].enabled = false
    d.companyPreferences.items[1].text = 'Changed model text'
    d.areas.items[0].enabled = false
    d.areas.items.push({
      key: 'r:x',
      name: 'Observability',
      description: '',
      examples: [],
      origin: 'run',
      enabled: true,
      saved: null
    })

    const params = normalizeLaunchParams(d, s.launchState().saved, false)
    saveLaunchBlock(db, 'wishes', params)
    expect(db.getProfile().preferences.countries).toEqual(['PL'])
    expect(db.getCriteria().hard.excludedDomains).toEqual(['Gambling']) // rules not saved with wishes

    const r = saveLaunchBlock(db, 'companyPreferences', params)
    expect(r.notSaved).toEqual(['Observability'])
    expect(db.customPreferences('company')[0].text).toBe('Small product teams')
    const generated = db.preferenceItems('company').find((x) => x.origin === 'generated')!
    expect(generated.enabled).toBe(false)
    expect(generated.origin === 'generated' && generated.card.conclusion).toBe('Prefers companies in observability')

    saveLaunchBlock(db, 'areas', params)
    expect(db.listInterestAreas().map((a) => [a.name, a.active, a.origin])).toEqual([
      ['Developer tools', false, 'custom'],
      ['Observability', true, 'custom']
    ])

    saveLaunchBlock(db, 'rules', params)
    expect(db.getCriteria().hard.excludedDomains).toEqual([])
  })
})

describe('Stage 5: choose directions', () => {
  it('asks offline from the draft (not the saved settings), at most five options, conflicts flagged', async () => {
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.wishes = 'Draft-only wish: analytics'
    const adapter = new FakeResearchAdapter(() =>
      JSON.stringify({
        options: [
          { title: 'Analytics', what: 'BI dashboards', roles: 'Senior frontend', basis: 'wish', conflicts: [] },
          { title: 'Gambling UIs', what: 'Betting apps', roles: 'Frontend', basis: 'resume', conflicts: [] }
        ]
      })
    )
    const params = normalizeLaunchParams(d, s.launchState().saved, false)
    const { options, optionsFor } = await new DirectionService({ adapter, canUse: async () => true }).suggest(params)
    // Plan 8.2: offline, on the draft's account and model.
    expect(adapter.sessions).toMatchObject([{ web: 'off', provider: 'openai' }])
    expect(adapter.prompts[0]).toContain('Draft-only wish: analytics')
    expect(adapter.prompts[0]).not.toContain('Product teams')
    expect(options[1].conflicts).toEqual(['Gambling']) // found by the app's own check
    expect(optionsFor).toBe(directionInputs(params))

    // Picked options go into the prompt; changing an input outdates them.
    d.direction = { mode: 'choose', text: '', options, picked: [0], optionsFor }
    const preview = await s.preview(d)
    expect(preview.prompt).toContain('Analytics: BI dashboards (roles: Senior frontend)')
    expect(preview.prompt).not.toContain('Betting apps')
    const changed = clone(preview.params)
    changed.wishes = 'Something else'
    expect(directionInputs(changed)).not.toBe(optionsFor)

    const six = new FakeResearchAdapter(() =>
      JSON.stringify({
        options: Array.from({ length: 6 }, (_, i) => ({
          title: `T${i}`,
          what: 'w',
          roles: '',
          basis: 'b',
          conflicts: []
        }))
      })
    )
    await expect(new DirectionService({ adapter: six, canUse: async () => true }).suggest(params)).rejects.toThrow(
      /E:schemaFailedTwice/
    )
  })

  it('the direction prompt holds only switched-on sources of the draft', async () => {
    await withPreferences()
    const { s } = service()
    const d = clone(s.launchState().saved)
    d.companyPreferences.use = false
    const prompt = buildDirectionPrompt(normalizeLaunchParams(d, s.launchState().saved, false))
    expect(prompt).not.toContain('observability')
    // Plan 7.11: the resume is always part of the context.
    expect(prompt).toContain('<<<RESUME')
  })
})

describe('plan 4.5: cold start', () => {
  it('automatic direction with no preference or area switched on needs a direction; any one of them is enough', async () => {
    const { needsDirection } = await import('../src/shared/search/launch')
    const { s } = service()
    const d = clone(s.launchState().saved)
    expect(needsDirection(d)).toBe(true)
    expect(needsDirection({ ...d, direction: { ...d.direction, mode: 'custom', text: 'x' } })).toBe(false)
    db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    const withArea = clone(s.launchState().saved)
    expect(needsDirection(withArea)).toBe(false)
    expect(needsDirection({ ...withArea, areas: { ...withArea.areas, use: false } })).toBe(true)
    db.addCustomPreference('job', 'Product teams', 'more')
    expect(needsDirection({ ...clone(s.launchState().saved), areas: { ...withArea.areas, use: false } })).toBe(false)
  })
})

describe('plan 7.14: free search', () => {
  it('runs without a direction, even on a cold start; picked options and own text are never sent', async () => {
    const { needsDirection } = await import('../src/shared/search/launch')
    const { s, adapter } = service()
    const d = clone(s.launchState().saved)
    const option = { title: 'Betting apps', what: 'odds UIs', roles: '', basis: 'b', conflicts: [] }
    d.direction = { mode: 'free', text: 'Tracing UIs', options: [option], picked: [0], optionsFor: null }
    expect(needsDirection(d)).toBe(false) // a cold start is allowed

    const preview = await s.preview(d)
    expect(preview.prompt).toContain('# Direction of this run: none (free search)')
    expect(preview.prompt).not.toContain('Tracing UIs')
    expect(preview.prompt).not.toContain('Betting apps')
    expect(preview.prompt).not.toContain('Choose one to three concrete directions yourself')
    // The resume and the rules stay part of the run.
    expect(preview.prompt).toContain('<<<RESUME')
    expect(preview.prompt).toContain('Gambling')

    const run = await s.run(() => {}, 'manual', preview.id)
    expect(run.launch).toMatchObject({ mode: 'free', direction: '' })
    expect(adapter.prompts.at(-1)).not.toContain('Tracing UIs')
    // The saved settings keep their own direction mode.
    expect(s.launchState().saved.direction.mode).toBe('auto')
  })
})

describe('plan 4.7: every known company in the run blacklist', () => {
  it('a new dialog draft leaves every known company out; saved settings (and schedules) ban only Rejected me / Excluded', async () => {
    const { initialDraft, runBlacklist } = await import('../src/shared/search/launch')
    db.setCompanyListStatus('Acme', 'applied')
    db.setCompanyListStatus('Banned', 'rejected')
    db.addCompany('Known Co')
    const { s } = service()
    const state = s.launchState()
    expect(runBlacklist(state.saved).map((c) => c.name)).toEqual(['Banned'])
    expect(state.initial).toEqual(initialDraft(state.saved))
    expect(runBlacklist(state.initial).map((c) => c.name)).toEqual(['Acme', 'Banned', 'Known Co'])
    // The default is not an edit, but it is a difference from the settings, kept as one counted entry.
    expect(launchChanges(state.initial, state.initial)).toEqual([])
    expect(launchChanges(state.saved, state.initial)).toEqual([
      { block: 'companies', kind: 'companiesExcluded', detail: '2' }
    ])
  })

  it('ticked companies are dropped; unticking allows their jobs; statuses, notes and ratings never change', async () => {
    const acme = db.setCompanyListStatus('Acme', 'applied')
    db.setCompanyRating(acme, 3)
    db.setCompanyNote(acme, 'nice')
    db.setCompanyListStatus('Beta', 'rejected')
    const beta = makeJob({ company: 'Beta', url: 'https://jobs.ashbyhq.com/beta/1', atsJobId: 'beta-1' })
    const fresh = makeJob({ company: 'Fresh Co', url: 'https://jobs.ashbyhq.com/fresh/1', atsJobId: 'fresh-1' })
    const { s } = service([ACME, beta, fresh])

    const all = s.launchState().initial
    const p1 = await s.preview(all)
    expect(p1.prompt).toMatch(/"name": "Acme",\s+"status": "excluded"/)
    expect(p1.prompt).toMatch(/"name": "Beta",\s+"status": "rejected"/)
    const r1 = await s.run(() => {}, 'manual', p1.id)
    // A company created by this very search is not in the snapshot, so it is not excluded.
    expect(r1.jobs.map((j) => j.company)).toEqual(['Fresh Co'])
    expect(r1.rejected.map((r) => [r.company, r.details])).toEqual(
      expect.arrayContaining([
        ['Acme', expect.stringContaining('excluded for this run')],
        ['Beta', expect.stringContaining('rejected')]
      ])
    )

    db.clearJobs()
    const open = structuredClone(s.launchState().initial)
    open.companies = open.companies.map((c) => ({ ...c, excluded: false }))
    const p2 = await s.preview(open)
    expect(p2.prompt).toMatch(/"name": "Beta",\s+"status": "known"/)
    const r2 = await s.run(() => {}, 'manual', p2.id)
    expect(r2.jobs.map((j) => j.company).sort()).toEqual(['Acme', 'Beta', 'Fresh Co'])
    expect(r2.launch!.changes.map((c) => c.kind)).toContain('banLifted')

    expect(db.getCompany(acme)).toMatchObject({ status: 'applied', rating: 3, note: 'nice' })
    expect(db.companyStatus('Beta')).toBe('rejected')
  })
})

describe('plan 4.4 / 4.6: interest areas in the search', () => {
  it('only switched-on areas reach the prompt; a deleted one is gone; conflicts with hard rules are found', async () => {
    const { areaConflicts } = await import('../src/shared/search/launch')
    const on = db.addInterestArea({ name: 'Developer tools', description: '', examples: [] })
    const off = db.addInterestArea({ name: 'Online betting', description: 'Gambling products', examples: [] })
    db.setInterestAreaActive(off.id, false)
    const { s } = service()
    expect(s.buildPrompt()).toContain('Developer tools')
    expect(s.buildPrompt()).not.toContain('Online betting')
    db.deleteInterestArea(on.id)
    expect(s.buildPrompt()).not.toContain('Developer tools')
    expect(
      areaConflicts({ name: 'Online betting', description: 'Gambling products', examples: [] }, db.getCriteria().hard)
    ).toEqual(['Gambling'])
  })

  it('the prompt has no condition the user cannot see or edit (plan 5.6)', () => {
    const { s } = service()
    expect(s.buildPrompt()).not.toContain('user-facing product scenario')
  })
})

describe('plan 5.1: the job limit ends the run', () => {
  it('stores at most N new matching jobs; a job found again does not count; extras go to Dropped jobs', async () => {
    const job = (n: number) =>
      makeJob({ company: `Co ${n}`, url: `https://jobs.ashbyhq.com/co${n}/1`, atsJobId: `co-${n}` })
    // An earlier run already stored job 1.
    const first = service([job(1)])
    await first.s.run(() => {}, 'manual', (await first.s.preview()).id)

    const { s } = service([job(1), job(2), job(3), job(4), job(5)])
    const d = structuredClone(s.launchState().saved)
    d.maxJobs = 2
    const run = await s.run(() => {}, 'manual', (await s.preview(d)).id)
    expect(run.jobs.map((j) => [j.company, j.change])).toEqual([
      ['Co 1', 'seen'],
      ['Co 2', 'new'],
      ['Co 3', 'new']
    ])
    expect(run.rejected.filter((r) => r.reason === 'over_limit').map((r) => r.company)).toEqual(['Co 4', 'Co 5'])
    const dropped = db.listDropped().filter((x) => x.reason === 'over_limit')
    expect(dropped.map((x) => x.company).sort()).toEqual(['Co 4', 'Co 5'])
    // Kept in full, so it can be added to the jobs list from Dropped jobs.
    expect(db.droppedFinding(dropped[0].id)).toMatchObject({ company: dropped[0].company })
  })
})
