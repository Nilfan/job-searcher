import type { SourceAdapter, SourceContext, SourceOutcome, SourcePosting } from './types'

/**
 * Ashby (plan 4.8 addendum). A posting link is `https://jobs.ashbyhq.com/<board>/<posting-id>`, optionally followed
 * by `/application`; query and fragment (tracking) are ignored. The host must be exactly jobs.ashbyhq.com: a domain or
 * a query that merely contains "ashby" is not Ashby.
 *
 * The official Job Postings API (https://developers.ashbyhq.com/docs/public-job-posting-api) returns the whole public
 * board: `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`. Only the one entry
 * whose `jobUrl` points to the same board and posting id is used; the rest of the board is dropped here and never
 * reaches the model or the database. Nothing about the user is sent: a plain GET with no credentials.
 */
export interface AshbyRef {
  board: string
  postingId: string
}

const HOST = 'jobs.ashbyhq.com'
const BOARD = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DEFAULT_TIMEOUT_MS = 20_000
/** A large board is a few MB; anything bigger is refused, not parsed. */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024
/** The description sent to the model, at most. */
export const DESCRIPTION_MAX_CHARS = 40_000

export function matchAshbyUrl(url: string): AshbyRef | null {
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.hostname.toLowerCase() !== HOST) return null
  if (u.username || u.password || (u.port && u.port !== '443' && u.port !== '80')) return null
  let parts: string[]
  try {
    parts = u.pathname
      .split('/')
      .filter(Boolean)
      .map((p) => decodeURIComponent(p))
  } catch {
    return null
  }
  if (parts.length === 3 && parts[2].toLowerCase() === 'application') parts = parts.slice(0, 2)
  if (parts.length !== 2) return null
  const [board, postingId] = parts
  if (!BOARD.test(board) || !UUID.test(postingId)) return null
  return { board, postingId: postingId.toLowerCase() }
}

export function ashbyApiUrl(ref: AshbyRef): string {
  return `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(ref.board)}?includeCompensation=true`
}

const sameRef = (a: AshbyRef | null, b: AshbyRef) =>
  a !== null && a.board.toLowerCase() === b.board.toLowerCase() && a.postingId === b.postingId

const str = (x: unknown, max = 500): string | null => {
  if (typeof x !== 'string') return null
  const t = x.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }

/** HTML → plain text: scripts and styles dropped, block ends kept as line breaks, tags removed, entities decoded. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|iframe|template)[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|ul|ol|tr|section)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+|#39);/gi, (m, e: string) => {
      const k = e.toLowerCase()
      if (k in ENTITIES) return ENTITIES[k]
      const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : k.startsWith('#') ? Number(k.slice(1)) : NaN
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    })
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Published compensation, as the API states it; amounts keep their currency and interval. */
function compensationOf(x: unknown): string[] {
  if (!x || typeof x !== 'object') return []
  const c = x as Record<string, unknown>
  const out: string[] = []
  for (const key of ['compensationTierSummary', 'scrapeableCompensationSalarySummary']) {
    const s = str(c[key])
    if (s && !out.includes(s)) out.push(s)
  }
  const parts = Array.isArray(c.summaryComponents) ? c.summaryComponents : []
  for (const p of parts.slice(0, 20)) {
    if (!p || typeof p !== 'object') continue
    const v = p as Record<string, unknown>
    const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? String(n) : null)
    const min = num(v.minValue)
    const max = num(v.maxValue)
    if (!min && !max) continue
    const range = min && max && min !== max ? `${min}–${max}` : (min ?? max)
    const line = [
      `${str(v.compensationType, 60) ?? 'Compensation'}: ${range}`,
      str(v.currencyCode, 10),
      str(v.interval, 40) ? `(${str(v.interval, 40)})` : null
    ]
      .filter(Boolean)
      .join(' ')
    if (!out.includes(line)) out.push(line)
  }
  return out
}

function postalAddress(x: unknown): string | null {
  const p = (x as { postalAddress?: Record<string, unknown> } | null)?.postalAddress
  if (!p || typeof p !== 'object') return null
  return str([p.addressLocality, p.addressRegion, p.addressCountry].filter((v) => typeof v === 'string').join(', '))
}

/** One API entry → the posting the model reads; null when it has no description at all. */
export function postingOf(job: Record<string, unknown>): SourcePosting | null {
  const plain = typeof job.descriptionPlain === 'string' ? job.descriptionPlain.trim() : ''
  const html = typeof job.descriptionHtml === 'string' ? htmlToText(job.descriptionHtml) : ''
  const description = (plain || html).slice(0, DESCRIPTION_MAX_CHARS)
  if (!description) return null
  const secondary = Array.isArray(job.secondaryLocations) ? job.secondaryLocations : []
  const locations = [
    str(job.location) ?? postalAddress(job.address),
    ...secondary.map((s) => (s && typeof s === 'object' ? str((s as Record<string, unknown>).location) : null))
  ].filter((l): l is string => l !== null)
  const employment = [str(job.employmentType, 60), str(job.workplaceType, 60), job.isRemote === true ? 'Remote' : null]
  return {
    title: str(job.title) ?? '',
    locations: [...new Set(locations)].slice(0, 20),
    employment: [...new Set(employment.filter((e): e is string => e !== null))],
    department: str(job.department),
    team: str(job.team),
    publishedAt: str(job.publishedAt, 40),
    compensation: compensationOf(job.compensation),
    description
  }
}

/** The body as text, refusing anything over `max` bytes (by header and while reading). */
async function readCapped(res: Response, max: number): Promise<string | null> {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return null
  if (!res.body) return (await res.text()).slice(0, max + 1)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export const ashbySource: SourceAdapter<AshbyRef> = {
  kind: 'ashby_api',
  match: matchAshbyUrl,
  async read(ref: AshbyRef, sourceUrl: string, ctx: SourceContext): Promise<SourceOutcome> {
    const apiUrl = ashbyApiUrl(ref)
    const fail = (problem: Extract<SourceOutcome, { ok: false }>['problem'], detail = ''): SourceOutcome => ({
      ok: false,
      kind: 'ashby_api',
      apiUrl,
      problem,
      detail
    })
    const timeout = AbortSignal.timeout(ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    let body: string | null
    try {
      // One request, no retries: a failure is reported, never looped on.
      const res = await ctx.fetch(apiUrl, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.any([ctx.signal, timeout])
      })
      if (res.status === 429) return fail('rate_limited', 'HTTP 429')
      if (!res.ok) return fail('http_error', `HTTP ${res.status}`)
      body = await readCapped(res, ctx.maxBytes ?? DEFAULT_MAX_BYTES)
    } catch (e) {
      // The user's Stop is the import's own cancel, handled by the service.
      if (ctx.signal.aborted) throw e
      if (timeout.aborted) return fail('timeout')
      return fail('network', e instanceof Error ? e.message : String(e))
    }
    if (body === null) return fail('too_large')
    let data: unknown
    try {
      data = JSON.parse(body)
    } catch {
      return fail('bad_response', 'not JSON')
    }
    const jobs = (data as { jobs?: unknown } | null)?.jobs
    if (!Array.isArray(jobs)) return fail('bad_response', 'no "jobs" list')
    const matches = jobs.filter(
      (j): j is Record<string, unknown> =>
        Boolean(j) &&
        typeof j === 'object' &&
        sameRef(matchAshbyUrl(String((j as { jobUrl?: unknown }).jobUrl ?? '')), ref)
    )
    if (matches.length === 0) return fail('not_in_board')
    if (matches.length > 1) return fail('ambiguous', `${matches.length} entries`)
    const posting = postingOf(matches[0])
    if (!posting || !posting.title) return fail('no_description')
    return {
      ok: true,
      read: {
        kind: 'ashby_api',
        sourceUrl,
        apiUrl,
        jobUrl: String(matches[0].jobUrl),
        fetchedAt: ctx.now().toISOString(),
        posting
      }
    }
  }
}
