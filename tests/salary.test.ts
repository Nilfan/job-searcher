import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { demoSalaryAnswer } from '../src/main/salary/demo'
import { buildSalaryPrompt } from '../src/main/salary/prompt'
import { SalaryService } from '../src/main/salary/service'
import { parseSalaryOutput } from '../src/main/salary/validate'
import { compareSalary, salaryBasis, type ComparableAmount } from '../src/shared/search/salary'
import { makeJob } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-salary-'))
  db = new AppDb(join(dir, 'app.db'))
  db.savePreferences({ ...db.getProfile().preferences, countries: ['DE', 'AM'] })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** DEMO data for tests: a job without salary information. */
function addJob(n: number, overrides: Parameters<typeof makeJob>[0] = {}): number {
  return db.upsertJob(
    null,
    makeJob({ url: `https://jobs.example.com/${n}`, atsJobId: `j${n}`, salaries: [], ...overrides }),
    true
  ).jobId
}

const SRC = 'https://example.com/careers/other-role'
const amount = (over: Record<string, unknown> = {}) => ({
  basis: 'comparable_role',
  component: 'base',
  min: 70000,
  max: 85000,
  currency: 'eur',
  period: 'year',
  country: 'Germany',
  level: 'Senior',
  comparison: 'Example GmbH, Senior Backend Engineer, Berlin',
  sample: null,
  differences: 'Backend instead of frontend',
  publishedAt: '2026-10',
  sourceUrl: SRC,
  quote: '€70,000 – €85,000',
  confidence: 'medium',
  ...over
})
const answer = (amounts: unknown[] = [amount()], over: Record<string, unknown> = {}) =>
  JSON.stringify({
    outcome: amounts.length ? 'found' : 'insufficient',
    amounts,
    explanation: 'A comparable role of the same company.',
    unknowns: [],
    ...over
  })

function service(adapter: FakeResearchAdapter, timeoutMs?: number) {
  return new SalaryService({ db, adapter, canUse: async () => true, timeoutMs })
}

describe('validation of a salary answer', () => {
  it('accepts a sourced amount and normalizes the country and currency', () => {
    const out = parseSalaryOutput(answer(), ['DE'])
    expect(out.ok).toBe(true)
    if (out.ok) expect(out.answer.amounts[0]).toMatchObject({ country: 'DE', currency: 'EUR' })
  })

  it('refuses an amount of another country (a US range is not moved to Germany)', () => {
    const out = parseSalaryOutput(answer([amount({ country: 'United States', currency: 'USD' })]), ['DE'])
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.errors.join('\n')).toContain('not a country of this job')
  })

  it('needs a source, a quote and a real number; never a guessed range', () => {
    const out = parseSalaryOutput(answer([amount({ sourceUrl: 'not a url', quote: ' ', min: null, max: null })]), [
      'DE'
    ])
    expect(out.ok).toBe(false)
    if (!out.ok) {
      const text = out.errors.join('\n')
      expect(text).toContain('sourceUrl')
      expect(text).toContain('quote')
      expect(text).toContain('min or max')
    }
    expect(parseSalaryOutput(answer([amount({ min: 90000, max: 80000 })]), ['DE']).ok).toBe(false)
  })

  it('a comparable role names what it is compared with; regional data names its sample', () => {
    expect(parseSalaryOutput(answer([amount({ comparison: null })]), ['DE']).ok).toBe(false)
    expect(parseSalaryOutput(answer([amount({ basis: 'regional', comparison: null, sample: null })]), ['DE']).ok).toBe(
      false
    )
    expect(
      parseSalaryOutput(
        answer([amount({ basis: 'regional', comparison: null, sample: 'Destatis 2025, software developers, Berlin' })]),
        ['DE']
      ).ok
    ).toBe(true)
  })

  it('"insufficient" has no amounts and "found" has some', () => {
    expect(parseSalaryOutput(answer([]), ['DE']).ok).toBe(true)
    expect(parseSalaryOutput(answer([amount()], { outcome: 'insufficient' }), ['DE']).ok).toBe(false)
    expect(parseSalaryOutput(answer([], { outcome: 'found' }), ['DE']).ok).toBe(false)
  })
})

describe('salary research of selected jobs', () => {
  it('researches only jobs with unknown salary; a job with a posting salary is skipped', async () => {
    const unknown = addJob(1)
    const known = db.upsertJob(null, makeJob(), true).jobId // has a posting range
    const adapter = new FakeResearchAdapter(() => answer())
    const s = service(adapter)

    const plan = s.plan([unknown, known])
    expect(plan.targets.map((x) => x.id)).toEqual([unknown])
    expect(plan.skipped.map((x) => x.id)).toEqual([known])

    const state = await s.fill([unknown, known], { model: 'light', effort: 'low' })
    expect(adapter.prompts).toHaveLength(1)
    expect(adapter.sessions[0]).toMatchObject({ web: 'live', model: 'light', effort: 'low' })
    expect(state.items.find((i) => i.id === known)?.state).toBe('skipped')
    expect(state.items.find((i) => i.id === unknown)?.state).toBe('found')

    const job = db.getJob(unknown)!
    expect(job.salaries).toHaveLength(1)
    expect(job.salaries[0]).toMatchObject({
      kind: 'comparable_role',
      origin: 'research',
      country: 'DE',
      currency: 'EUR',
      confidence: 'medium',
      basis: { comparison: 'Example GmbH, Senior Backend Engineer, Berlin', differences: 'Backend instead of frontend' }
    })
    expect(job.salaries[0].sources[0].url).toBe(SRC)
    expect(job.salaryResearch).toMatchObject({ outcome: 'found', model: 'light' })
    // The known posting salary is still the posting's.
    expect(db.getJob(known)!.salaries[0]).toMatchObject({ kind: 'job_posting_range', origin: 'finding', basis: null })
  })

  it('all selected jobs have a salary: explains it without a model call', async () => {
    const known = db.upsertJob(null, makeJob(), true).jobId
    const adapter = new FakeResearchAdapter(() => answer())
    const state = await service(adapter).fill([known], { model: null, effort: null })
    expect(adapter.prompts).toHaveLength(0)
    expect(state.running).toBe(false)
    expect(state.items).toEqual([expect.objectContaining({ id: known, state: 'skipped' })])
  })

  it('no usable data: "insufficient" is stored without a number and is not a known salary', async () => {
    const id = addJob(1)
    const adapter = new FakeResearchAdapter(() => answer([]))
    const s = service(adapter)
    await s.fill([id], { model: null, effort: null })
    expect(db.getJob(id)!.salaries).toEqual([])
    expect(db.getJob(id)!.salaryResearch?.outcome).toBe('insufficient')
    // A later run researches it again.
    expect(s.plan([id]).targets.map((x) => x.id)).toEqual([id])
  })

  it('keeps the brief, stars, note, status, dates and validity', async () => {
    const id = addJob(1)
    db.setJobRating(id, 4)
    db.setJobNote(id, 'mine')
    db.setJobStatus(id, 'applied', '2026-12-01')
    const before = db.getJob(id)!
    await service(new FakeResearchAdapter(() => answer())).fill([id], { model: null, effort: null })
    const after = db.getJob(id)!
    expect(after).toMatchObject({
      rating: 4,
      note: 'mine',
      status: 'applied',
      appliedAt: '2026-12-01',
      validity: before.validity,
      brief: before.brief
    })
  })

  it('plan 7.14: known salaries are skipped unless the re-check option is on', () => {
    const unknown = addJob(1)
    const known = db.upsertJob(null, makeJob(), true).jobId
    const s = service(new FakeResearchAdapter(() => answer()))
    expect(s.plan([unknown, known, unknown]).targets).toEqual([expect.objectContaining({ id: unknown, known: false })])
    const again = s.plan([unknown, known], true)
    expect(again.targets.map((x) => [x.id, x.known])).toEqual([
      [unknown, false],
      [known, true]
    ])
    expect(again.skipped).toEqual([])
  })

  it('plan 7.14: a re-check replaces earlier research only with new amounts; the posting salary stays', async () => {
    const id = addJob(1)
    await service(new FakeResearchAdapter(() => answer())).fill([id], { model: null, effort: null })
    const first = db.getJob(id)!.salaries
    expect(first).toHaveLength(1)

    // No usable data now: the known amount and its source stay; only the outcome is recorded.
    await service(new FakeResearchAdapter(() => answer([]))).fill([id], { model: null, effort: null }, true)
    expect(db.getJob(id)!.salaries).toEqual(first)
    expect(db.getJob(id)!.salaryResearch?.outcome).toBe('insufficient')

    // New amounts: earlier research is replaced.
    const state = await service(new FakeResearchAdapter(() => answer([amount({ min: 90000, max: 95000 })]))).fill(
      [id],
      { model: null, effort: null },
      true
    )
    expect(state.items[0].state).toBe('found')
    expect(db.getJob(id)!.salaries.map((x) => [x.origin, x.min])).toEqual([['research', 90000]])

    // A job with a posting salary keeps it next to the new research.
    const known = db.upsertJob(null, makeJob(), true).jobId
    await service(new FakeResearchAdapter(() => answer())).fill([known], { model: null, effort: null }, true)
    expect(db.getJob(known)!.salaries.map((x) => x.origin)).toEqual(['finding', 'research'])
  })

  it('plan 7.14: a failed re-check keeps the known salary', async () => {
    const known = db.upsertJob(null, makeJob(), true).jobId
    const before = db.getJob(known)!.salaries
    const adapter = new FakeResearchAdapter(() => 'not json at all')
    const state = await service(adapter).fill([known], { model: null, effort: null }, true)
    expect(state.items[0].state).toBe('error')
    expect(db.getJob(known)!.salaries).toEqual(before)
    expect(db.getJob(known)!.salaryResearch?.outcome).toBe('error')
  })

  it('a salary that appeared during the request is not overwritten', async () => {
    const id = addJob(1)
    const adapter = new FakeResearchAdapter(() => {
      // A search found the posting range while the research ran.
      db.upsertJob(null, makeJob({ url: 'https://jobs.example.com/1', atsJobId: 'j1' }), true)
      return answer()
    })
    const state = await service(adapter).fill([id], { model: null, effort: null })
    expect(state.items[0].state).toBe('skipped')
    expect(db.getJob(id)!.salaries.map((x) => x.origin)).toEqual(['finding'])
    expect(db.getJob(id)!.salaryResearch).toBeNull()
  })

  it('an invalid answer twice is an error for that job only; others are saved', async () => {
    const bad = addJob(1, { title: 'Bad answer' })
    const good = addJob(2)
    const adapter = new FakeResearchAdapter((_attempt, prompt) =>
      prompt.includes('Bad answer') || prompt.startsWith('Your previous answer') ? '{"oops": 1}' : answer()
    )
    const state = await service(adapter).fill([bad, good], { model: null, effort: null })
    expect(state.items.find((i) => i.id === bad)?.state).toBe('error')
    expect(state.items.find((i) => i.id === good)?.state).toBe('found')
    expect(db.getJob(bad)!.salaryResearch?.outcome).toBe('error')
    expect(db.getJob(bad)!.salaries).toEqual([])
    expect(db.getJob(good)!.salaries).toHaveLength(1)
  })

  it('cancel keeps the jobs already saved and stores nothing for the rest', async () => {
    const ids = [addJob(1), addJob(2), addJob(3), addJob(4)]
    let calls = 0
    let s: SalaryService
    const adapter = new FakeResearchAdapter(async () => {
      calls++
      if (calls === 3) {
        s.cancel()
        throw new Error('aborted')
      }
      return answer()
    })
    s = service(adapter)
    const state = await s.fill(ids, { model: null, effort: null })
    const saved = ids.filter((id) => db.getJob(id)!.salaries.length > 0)
    expect(saved.length).toBe(2)
    expect(state.items.filter((i) => i.state === 'cancelled').length).toBe(2)
    for (const id of ids.filter((x) => !saved.includes(x))) expect(db.getJob(id)!.salaryResearch).toBeNull()
  })

  it('a usage limit stops the run', async () => {
    const ids = [addJob(1), addJob(2), addJob(3)]
    const adapter = new FakeResearchAdapter(() => {
      throw new Error("You've hit your usage limit.")
    })
    const s = new SalaryService({ db, adapter, canUse: async () => true })
    const state = await s.fill(ids, { model: null, effort: null })
    expect(state.items.filter((i) => i.state === 'error').length).toBeGreaterThanOrEqual(1)
    expect(adapter.prompts.length).toBeLessThan(3)
  })

  it('the prompt carries the job, its country and the evidence rules; the demo answer validates', () => {
    const id = addJob(1)
    const job = db.getJob(id)!
    const prompt = buildSalaryPrompt(
      {
        company: job.company,
        companyWebsite: null,
        title: job.title,
        url: job.url,
        level: job.brief?.level ?? null,
        jobCountries: ['Germany'],
        locations: ['Berlin'],
        candidateCountries: ['Germany', 'Armenia'],
        techStack: job.techStack,
        responsibilities: [],
        summary: job.finding.summary
      },
      { now: '2026-12-04T10:00:00Z', language: 'en' }
    )
    expect(prompt).toContain('Amounts must apply to: Germany')
    expect(prompt).toContain('not evidence')
    expect(parseSalaryOutput(demoSalaryAnswer(prompt), ['DE']).ok).toBe(true)
  })
})

describe('comparison with the wish', () => {
  const posting = (over: Partial<ComparableAmount> = {}): ComparableAmount => ({
    kind: 'job_posting_range',
    component: 'base',
    min: 80000,
    max: 100000,
    currency: 'EUR',
    period: 'year',
    ...over
  })
  const wish = { minSalary: 90000, currency: 'EUR' }

  it('is deterministic and never rejects an unknown salary', () => {
    expect(compareSalary([], wish).verdict).toBe('unknown')
    expect(compareSalary([posting()], { minSalary: null, currency: 'EUR' }).verdict).toBe('no_wish')
    expect(compareSalary([posting()], wish)).toEqual({ verdict: 'partly', basis: 'posting', mismatch: null })
    expect(compareSalary([posting({ min: 95000 })], wish).verdict).toBe('meets')
    expect(compareSalary([posting({ max: 85000 })], wish).verdict).toBe('below')
  })

  it('another currency, period or compensation type is uncertain; nothing is converted', () => {
    expect(compareSalary([posting({ currency: 'USD' })], wish)).toMatchObject({
      verdict: 'uncertain',
      mismatch: 'currency'
    })
    expect(compareSalary([posting({ period: 'month' })], wish)).toMatchObject({
      verdict: 'uncertain',
      mismatch: 'period'
    })
    expect(compareSalary([posting({ component: 'b2b_rate' })], wish)).toMatchObject({
      verdict: 'uncertain',
      mismatch: 'component'
    })
  })

  it('uses the posting first; a reference comparison says it is a reference', () => {
    const reference = posting({ kind: 'market_reference', min: 120000, max: 140000 })
    expect(compareSalary([reference, posting({ max: 85000 })], wish)).toMatchObject({
      verdict: 'below',
      basis: 'posting'
    })
    expect(compareSalary([reference], wish)).toMatchObject({ verdict: 'meets', basis: 'regional' })
    expect(salaryBasis('comparable_role')).toBe('comparable')
  })
})
