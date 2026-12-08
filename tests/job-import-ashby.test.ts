import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { buildJobImportApiPrompt } from '../src/main/job-import/prompt'
import { JobImportService } from '../src/main/job-import/service'
import { ashbyApiUrl, ashbySource, htmlToText, matchAshbyUrl } from '../src/main/job-import/sources/ashby'
import { officialRoute } from '../src/main/job-import/sources'
import { parseJobImportOutput } from '../src/main/job-import/validate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { makeJob } from './fixtures'

const ID = '0f1e2d3c-4b5a-4968-8776-655443322110'
const OTHER = '11111111-2222-4333-8444-555555555555'
const GIVEN = `https://jobs.ashbyhq.com/acme/${ID}`
const API = 'https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true'
const NOW = '2026-12-06T10:00:00.000Z'
const DESCRIPTION = 'We build observability tools. You will own the trace waterfall in React and TypeScript.'

const entry = (over: Record<string, unknown> = {}) => ({
  title: 'Senior Frontend Engineer',
  location: 'Berlin',
  secondaryLocations: [{ location: 'Remote (Germany)' }],
  department: 'Engineering',
  team: 'Tracing UI',
  isListed: true,
  isRemote: false,
  workplaceType: 'Hybrid',
  employmentType: 'FullTime',
  descriptionPlain: DESCRIPTION,
  descriptionHtml: `<p>${DESCRIPTION}</p>`,
  publishedAt: '2026-11-30T09:00:00.000Z',
  jobUrl: GIVEN,
  applyUrl: `${GIVEN}/application`,
  compensation: {
    compensationTierSummary: '€90K – €110K',
    summaryComponents: [
      { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'EUR', minValue: 90000, maxValue: 110000 }
    ]
  },
  ...over
})

/** A board with the posting, a similar role and a role of another board; the app must pick only ours. */
const board = (
  jobs: unknown[] = [
    entry(),
    entry({ title: 'Senior Frontend Engineer', jobUrl: `https://jobs.ashbyhq.com/acme/${OTHER}` }),
    entry({ jobUrl: `https://jobs.ashbyhq.com/other/${ID}` })
  ]
) => JSON.stringify({ apiVersion: '1', jobs })

type FetchCall = { url: string; init?: RequestInit }
function fakeFetch(respond: (url: string) => Response | Promise<Response>, calls: FetchCall[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return respond(String(input))
  }) as typeof fetch
}
const ok = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
const ctx = (f: typeof fetch, signal = new AbortController().signal, extra = {}) => ({
  fetch: f,
  signal,
  now: () => new Date(NOW),
  ...extra
})

describe('recognising an Ashby posting link', () => {
  it('accepts only jobs.ashbyhq.com/<board>/<posting-id>, by the parsed URL', () => {
    expect(matchAshbyUrl(GIVEN)).toEqual({ board: 'acme', postingId: ID })
    expect(matchAshbyUrl(`${GIVEN}/application?utm_source=x#apply`)).toEqual({ board: 'acme', postingId: ID })
    expect(matchAshbyUrl(`https://jobs.ashbyhq.com/acme/${ID.toUpperCase()}/`)).toEqual({
      board: 'acme',
      postingId: ID
    })
    for (const bad of [
      `https://jobs.ashbyhq.com.evil.example/acme/${ID}`,
      `https://ashbyhq.com/acme/${ID}`,
      `https://evil-ashby.example/acme/${ID}`,
      `https://jobs.example.com/acme/${ID}?ats=jobs.ashbyhq.com`,
      `https://jobs.ashbyhq.com/acme`,
      `https://jobs.ashbyhq.com/acme/not-a-uuid`,
      `https://jobs.ashbyhq.com/acme/${ID}/extra/path`,
      `https://user:pw@jobs.ashbyhq.com/acme/${ID}`,
      `ftp://jobs.ashbyhq.com/acme/${ID}`
    ])
      expect(matchAshbyUrl(bad), bad).toBeNull()
    expect(officialRoute(GIVEN)).toBe('ashby_api')
    expect(officialRoute('https://boards.greenhouse.io/acme/jobs/1')).toBeNull()
  })

  it('builds the fixed, encoded API address', () => {
    expect(ashbyApiUrl({ board: 'acme', postingId: ID })).toBe(API)
    expect(ashbyApiUrl({ board: 'a.b_c-d', postingId: ID })).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/a.b_c-d?includeCompensation=true'
    )
  })
})

describe('reading one posting through the official API', () => {
  const ref = { board: 'acme', postingId: ID }

  it('keeps only the entry of this board and posting id; the rest of the board is dropped', async () => {
    const calls: FetchCall[] = []
    const out = await ashbySource.read(ref, GIVEN, ctx(fakeFetch(() => ok(board()), calls)))
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(API)
    expect(calls[0].init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' })
    expect(calls[0].init?.body).toBeUndefined()
    if (!out.ok) throw new Error(out.problem)
    expect(out.read).toMatchObject({ kind: 'ashby_api', sourceUrl: GIVEN, apiUrl: API, jobUrl: GIVEN, fetchedAt: NOW })
    expect(out.read.posting).toEqual({
      title: 'Senior Frontend Engineer',
      locations: ['Berlin', 'Remote (Germany)'],
      employment: ['FullTime', 'Hybrid'],
      department: 'Engineering',
      team: 'Tracing UI',
      publishedAt: '2026-11-30T09:00:00.000Z',
      compensation: ['€90K – €110K', 'Salary: 90000–110000 EUR (1 YEAR)'],
      description: DESCRIPTION
    })
  })

  it('cleans HTML when there is no plain text: no tags, scripts or styles', async () => {
    const html =
      '<h2>About</h2><p>We build &amp; ship <b>tools</b>.</p><script>alert("x")</script><style>p{}</style><ul><li>React</li><li>Not&nbsp;Vue</li></ul>'
    expect(htmlToText(html)).toBe('About\nWe build & ship tools.\n\n- React\n- Not Vue')
    const out = await ashbySource.read(
      ref,
      GIVEN,
      ctx(
        fakeFetch(() => ok(board([entry({ descriptionPlain: undefined, descriptionHtml: html, compensation: null })])))
      )
    )
    if (!out.ok) throw new Error(out.problem)
    expect(out.read.posting.description).not.toMatch(/<|alert/)
    expect(out.read.posting.compensation).toEqual([])
  })

  it('confirms nothing without exactly one matching entry (never by a similar title)', async () => {
    const missing = await ashbySource.read(
      ref,
      GIVEN,
      ctx(fakeFetch(() => ok(board([entry({ jobUrl: `https://jobs.ashbyhq.com/acme/${OTHER}` })]))))
    )
    expect(missing).toMatchObject({ ok: false, problem: 'not_in_board' })
    const twice = await ashbySource.read(ref, GIVEN, ctx(fakeFetch(() => ok(board([entry(), entry()])))))
    expect(twice).toMatchObject({ ok: false, problem: 'ambiguous' })
    const empty = await ashbySource.read(
      ref,
      GIVEN,
      ctx(fakeFetch(() => ok(board([entry({ descriptionPlain: '', descriptionHtml: '' })]))))
    )
    expect(empty).toMatchObject({ ok: false, problem: 'no_description' })
  })

  it('reports HTTP, format, size and network problems without retrying', async () => {
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => new Response('no', { status: 404 }), 'http_error'],
      [() => new Response('no', { status: 403 }), 'http_error'],
      [() => new Response('slow down', { status: 429 }), 'rate_limited'],
      [() => ok('<html>not json</html>'), 'bad_response'],
      [() => ok('{"jobs": 3}'), 'bad_response'],
      [() => ok(board()), 'too_large'],
      [() => Promise.reject(new TypeError('fetch failed')), 'network']
    ]
    for (const [respond, problem] of cases) {
      const calls: FetchCall[] = []
      const out = await ashbySource.read(
        ref,
        GIVEN,
        ctx(fakeFetch(respond, calls), undefined, problem === 'too_large' ? { maxBytes: 100 } : {})
      )
      expect(out, problem).toMatchObject({ ok: false, problem, apiUrl: API })
      expect(calls).toHaveLength(1)
    }
  })

  it('times out, and lets the user’s Stop through as a cancel', async () => {
    const hang: typeof fetch = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      )) as typeof fetch
    expect(await ashbySource.read(ref, GIVEN, ctx(hang, undefined, { timeoutMs: 20 }))).toMatchObject({
      ok: false,
      problem: 'timeout'
    })
    const stop = new AbortController()
    const reading = ashbySource.read(ref, GIVEN, ctx(hang, stop.signal))
    stop.abort('cancelled')
    await expect(reading).rejects.toThrow()
  })
})

describe('checking an answer made from the fetched text', () => {
  const read = {
    kind: 'ashby_api' as const,
    sourceUrl: GIVEN,
    apiUrl: API,
    jobUrl: GIVEN,
    fetchedAt: NOW,
    posting: {
      title: 'Senior Frontend Engineer',
      locations: ['Berlin'],
      employment: [],
      department: null,
      team: null,
      publishedAt: null,
      compensation: [],
      description: DESCRIPTION
    }
  }
  const countries = ['Germany', 'Armenia']
  const answer = (quote: string, url = API, findingUrl = GIVEN) => {
    const ev = [{ url, quote, checkedAt: NOW }]
    return JSON.stringify({
      outcome: 'job',
      reason: '',
      pagesRead: [],
      finding: makeJob({
        url: findingUrl,
        liveness: { status: 'open_confirmed', reason: 'Listed on the board', evidence: ev },
        countryFits: makeJob().countryFits.map((c) => ({ ...c, evidence: [] })),
        frontendShare: { level: 'dominant', frameworks: ['React'], evidence: ev },
        productFit: { domain: 'observability', userScenario: null, evidence: [] }
      }),
      notes: ''
    })
  }

  it('accepts a verbatim quote of the fetched text with the API or official URL', () => {
    expect(parseJobImportOutput(answer('own the trace  waterfall in React'), countries, GIVEN, read).ok).toBe(true)
    expect(parseJobImportOutput(answer('Senior Frontend Engineer', GIVEN), countries, GIVEN, read).ok).toBe(true)
  })

  it('refuses invented quotes, other addresses and the API address without fetched text', () => {
    const invented = parseJobImportOutput(answer('Unlimited vacation and a 4-day week'), countries, GIVEN, read)
    expect(invented).toMatchObject({ ok: false, kind: 'evidence' })
    const elsewhere = parseJobImportOutput(
      answer('own the trace waterfall', 'https://api.ashbyhq.com/posting-api/job-board/other'),
      countries,
      GIVEN,
      read
    )
    expect(elsewhere).toMatchObject({ ok: false, kind: 'evidence' })
    const swapped = parseJobImportOutput(
      answer('own the trace waterfall', API, `https://jobs.ashbyhq.com/acme/${OTHER}`),
      countries,
      GIVEN,
      read
    )
    expect(swapped).toMatchObject({ ok: false, kind: 'evidence' })
    // Without a matched entry the API host is not a posting page of its own.
    const noRead = parseJobImportOutput(answer('own the trace waterfall'), countries, 'https://jobs.example.com/1')
    expect(noRead).toMatchObject({ ok: false, kind: 'evidence' })
  })

  it('gives the model only this posting, as data, and says where it came from', () => {
    const prompt = buildJobImportApiPrompt(read, NOW)
    expect(prompt).toContain(`<<<DESCRIPTION\n${DESCRIPTION}\nDESCRIPTION>>>`)
    expect(prompt).toContain('requested by the app, not by you')
    expect(prompt).toContain('do not claim you checked the apply form')
    expect(prompt).toContain('Never replace it with another role')
  })
})

describe('the import falls back to the official API', () => {
  let dir: string
  let db: AppDb
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'js-ashby-'))
    db = new AppDb(join(dir, 'app.db'))
    db.setResume('cv.txt', 'Senior Frontend Engineer. React, TypeScript.')
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const unavailable = JSON.stringify({
    outcome: 'unavailable',
    reason: 'The page only loads with JavaScript.',
    pagesRead: [GIVEN],
    finding: null,
    notes: ''
  })
  const fromApi = (quote = 'own the trace waterfall in React') => {
    const ev = [{ url: API, quote, checkedAt: NOW }]
    return JSON.stringify({
      outcome: 'job',
      reason: 'One posting',
      pagesRead: [GIVEN, API],
      finding: makeJob({
        url: GIVEN,
        atsJobId: ID,
        liveness: { status: 'open_confirmed', reason: 'Listed on the public board', evidence: ev },
        countryFits: makeJob().countryFits.map((c) => ({ ...c, evidence: [] })),
        frontendShare: { level: 'dominant', frameworks: ['React'], evidence: ev },
        productFit: { domain: 'observability', userScenario: null, evidence: [] },
        salaries: []
      }),
      notes: ''
    })
  }
  const service = (adapter: FakeResearchAdapter, f: typeof fetch, gate?: AiGate) =>
    new JobImportService({ db, adapter, gate, fetch: f, canUse: async () => true, now: () => new Date(NOW) })
  const CHOICE = { provider: 'openai' as const, model: null, effort: null }

  it('JS page → exact API match → a full record, with honest origin', async () => {
    const calls: FetchCall[] = []
    const adapter = new FakeResearchAdapter((n) => (n === 0 ? unavailable : fromApi()))
    const result = await service(
      adapter,
      fakeFetch(() => ok(board()), calls)
    ).add(GIVEN, CHOICE)
    expect(calls.map((c) => c.url)).toEqual([API])
    expect(adapter.sessions).toHaveLength(1) // the same session: one task
    expect(adapter.prompts[1]).toContain(DESCRIPTION)
    // The rest of the board never reaches the model.
    expect(adapter.prompts[1]).not.toContain(OTHER)
    if (result.status !== 'added') throw new Error(result.status)
    expect(result.via).toBe('ashby_api')
    const job = db.getJob(result.jobId)!
    expect(job.importOrigin).toMatchObject({
      sourceUrl: GIVEN,
      officialUrl: GIVEN,
      pagesRead: [GIVEN], // the API address was requested by the app, not opened by the model
      appSource: { kind: 'ashby_api', apiUrl: API, jobUrl: GIVEN, fetchedAt: NOW }
    })
    expect(db.listJobs()).toHaveLength(1)

    // The same link again: updated, not copied; the user's stars stay.
    db.setJobRating(result.jobId, 5)
    const again = await service(
      new FakeResearchAdapter((n) => (n === 0 ? unavailable : fromApi())),
      fakeFetch(() => ok(board()))
    ).add(`${GIVEN}?utm_source=x`, CHOICE)
    expect(again).toMatchObject({ status: 'updated', jobId: result.jobId })
    expect(db.listJobs()).toHaveLength(1)
    expect(db.getJob(result.jobId)!.rating).toBe(5)
  })

  it('a posting missing from the board (maybe unlisted) adds nothing and says why, without calling it closed', async () => {
    const adapter = new FakeResearchAdapter(() => unavailable)
    const result = await service(
      adapter,
      fakeFetch(() => ok(board([])))
    ).add(GIVEN, CHOICE)
    expect(result).toMatchObject({
      status: 'unavailable',
      reason: 'The page only loads with JavaScript.',
      source: { kind: 'ashby_api', problem: 'not_in_board' }
    })
    expect(adapter.prompts).toHaveLength(1) // no second model call without a posting
    expect(db.listJobs()).toEqual([])
  })

  it('an invented quote from the API text is refused after one repair; nothing saved', async () => {
    const adapter = new FakeResearchAdapter((n) => (n === 0 ? unavailable : fromApi('Free lunch every day')))
    await expect(
      service(
        adapter,
        fakeFetch(() => ok(board()))
      ).add(GIVEN, CHOICE)
    ).rejects.toThrow(/E:importUnconfirmed/)
    expect(adapter.prompts).toHaveLength(3)
    expect(db.listJobs()).toEqual([])
  })

  it('other providers keep the old behaviour: no HTTP request', async () => {
    const calls: FetchCall[] = []
    const result = await service(
      new FakeResearchAdapter(() => unavailable),
      fakeFetch(() => ok(board()), calls)
    ).add('https://boards.greenhouse.io/acme/jobs/1', CHOICE)
    expect(result).toMatchObject({ status: 'unavailable', source: null })
    expect(calls).toEqual([])
  })

  it('a Stop during the HTTP request saves nothing and frees the gate', async () => {
    const gate = new AiGate()
    let started!: () => void
    const requested = new Promise<void>((r) => (started = r))
    const hang: typeof fetch = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        started()
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })) as typeof fetch
    const s = service(new FakeResearchAdapter(() => unavailable), hang, gate)
    const running = s.add(GIVEN, CHOICE)
    await requested
    s.cancel()
    await expect(running).rejects.toThrow(/E:cancelled/)
    expect(gate.busy).toBe(false)
    expect(db.listJobs()).toEqual([])
  })
})
