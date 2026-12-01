/** Identity rules for stored records: how URLs, company names and dropped jobs are compared. */

const TRACKING_PARAMS = /^(utm_.*|gh_src|gh_jid_src|source|src|ref|referrer|lever-source.*|ashby_.*|trk|fbclid|gclid)$/i

/** Lower-case host, no tracking parameters, no hash, no trailing slash. */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim())
    u.hash = ''
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key)
    u.searchParams.sort()
    const path = u.pathname.replace(/\/+$/, '')
    return `${u.protocol}//${u.host}${path}${u.search}`
  } catch {
    return raw.trim().toLowerCase()
  }
}

/** Legal suffixes and punctuation ignored; nothing else. "Peec AI" and "Peak AI" stay different. */
export function normalizeCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(gmbh|inc|ltd|llc|ag|se|bv|sa)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Key of a company card: the normalized name, or the lower-cased name when nothing is left of it. */
export function companyKey(name: string): string {
  return normalizeCompany(name) || name.trim().toLowerCase()
}

/** One dropped job = one row: by link, or by company + title when there is no link. */
export function droppedKey(c: { company: string; title: string | null; url: string | null }): string {
  return c.url ? normalizeUrl(c.url) : `nourl:${normalizeCompany(c.company)}|${(c.title ?? '').trim().toLowerCase()}`
}

/** Local calendar day, YYYY-MM-DD. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
