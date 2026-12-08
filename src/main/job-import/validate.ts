import { JobImportAnswer, checkJobUrl } from '../../shared/search/job-import'
import type { JobFinding } from '../../shared/search/result'
import { matchAshbyUrl } from './sources/ashby'
import type { SourceRead } from './sources'

/**
 * "format": the answer is not valid JSON or breaks the schema or the country order. "evidence": it claims a posting
 * but does not show that one was read (no official URL, no title or employer, no quote from the posting's own site).
 */
export type JobImportOutcomeCheck =
  { ok: true; answer: JobImportAnswer } | { ok: false; kind: 'format' | 'evidence'; errors: string[] }

const host = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Case, spacing and quote style do not matter when a quote is looked up in the fetched text. */
const normalized = (x: string) =>
  x
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

/** Everything the app gave the model about the posting, as one text. */
function sourceText(read: SourceRead): string {
  const p = read.posting
  return [p.title, ...p.locations, ...p.employment, p.department, p.team, ...p.compensation, p.description]
    .filter(Boolean)
    .join('\n')
}

/** Every evidence item of a finding: liveness, countries, stack, product, work authorization. */
function evidenceOf(f: JobFinding) {
  return [
    ...f.liveness.evidence,
    ...f.countryFits.flatMap((c) => c.evidence),
    ...f.frontendShare.evidence,
    ...f.productFit.evidence,
    ...f.workAuthorization.evidence
  ]
}

/**
 * Parses and checks the answer of adding one job by URL (plan 4.8): JSON, the strict schema, "finding" present only
 * for a posting, one country fit per candidate country in order, and enough proof that a concrete posting was read:
 * a valid official URL, a title and an employer, and at least one verbatim quote from the posting's own site (the
 * official page or the given link). Nothing is saved without that.
 */
export function parseJobImportOutput(
  raw: string,
  countries: readonly string[],
  givenUrl: string,
  /** Plan 4.8 addendum: the posting text the app fetched; its API address counts only together with that text. */
  fetched: SourceRead | null = null
): JobImportOutcomeCheck {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, kind: 'format', errors: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const parsed = JobImportAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      kind: 'format',
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }
  const answer = parsed.data
  if (answer.outcome !== 'job') {
    if (answer.finding !== null)
      return { ok: false, kind: 'format', errors: [`finding: must be null when outcome is "${answer.outcome}"`] }
    if (!answer.reason.trim()) return { ok: false, kind: 'format', errors: ['reason: say what the page is'] }
    return { ok: true, answer }
  }
  const f = answer.finding
  if (!f) return { ok: false, kind: 'format', errors: ['finding: required when outcome is "job"'] }
  const got = f.countryFits.map((c) => c.country)
  if (got.length !== countries.length || got.some((c, i) => c.toLowerCase() !== countries[i].toLowerCase()))
    return {
      ok: false,
      kind: 'format',
      errors: [`finding.countryFits: give exactly one entry per country, in this order: ${countries.join(', ')}`]
    }

  const problems: string[] = []
  if (!checkJobUrl(f.url).ok) problems.push('finding.url: give the full http(s) URL of the posting you read')
  if (!f.title.trim()) problems.push('finding.title: the posting has no title')
  if (!f.company.trim()) problems.push('finding.company: the posting names no employer')
  const sites = new Set([host(f.url), host(givenUrl)].filter(Boolean))
  if (!fetched) {
    const quoted = evidenceOf(f).some((e) => e.quote.trim() && sites.has(host(e.url)))
    if (!quoted)
      problems.push(
        'evidence: quote the posting itself (a verbatim quote with the URL of the official page or of the given link)'
      )
  } else {
    // Only the matched entry's own addresses, and the quote must really be in the text the app gave.
    const own = new Set([fetched.apiUrl, fetched.jobUrl, givenUrl].map(normalized))
    const text = normalized(sourceText(fetched))
    const quoted = evidenceOf(f).some(
      (e) => e.quote.trim().length >= 3 && own.has(normalized(e.url)) && text.includes(normalized(e.quote))
    )
    if (!quoted)
      problems.push(
        `evidence: quote the fetched posting verbatim (copy a short phrase from the text given), with url ${fetched.apiUrl} or ${fetched.jobUrl}`
      )
    if (matchAshbyUrl(f.url) === null || normalized(f.url) !== normalized(fetched.jobUrl))
      problems.push(`finding.url: use the official URL ${fetched.jobUrl}`)
  }
  if (problems.length) return { ok: false, kind: 'evidence', errors: problems }
  return { ok: true, answer }
}
