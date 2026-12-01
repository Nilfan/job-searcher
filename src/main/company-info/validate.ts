import { BASIC_FIELDS, CompanyInfoAnswer, DESCRIPTION_MAX } from '../../shared/search/company-info'

export type CompanyInfoOutcome = { ok: true; answer: CompanyInfoAnswer } | { ok: false; errors: string[] }

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

const clean = (s: string | null, max = 300) => {
  const t = s?.trim().replace(/\s+/g, ' ') ?? ''
  return t ? t.slice(0, max) : null
}

/**
 * Parses and checks a basic-information answer:
 * - JSON and the strict schema;
 * - URLs are http(s);
 * - for "found", every filled field is backed by a listed source, and every stack entry quotes its evidence;
 * - "ambiguous" offers at least one candidate.
 * Returns a normalized answer (trimmed text, nothing kept but the candidates unless found), or errors for one repair.
 */
export function parseCompanyInfoOutput(raw: string): CompanyInfoOutcome {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const parsed = CompanyInfoAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    }
  const a = parsed.data
  const errors: string[] = []

  if (a.identity.status === 'ambiguous') {
    if (a.identity.candidates.length === 0) errors.push('identity.candidates: list the companies the name may mean')
    if (errors.length) return { ok: false, errors }
    return { ok: true, answer: { ...nothing(a), identity: a.identity } }
  }
  if (a.identity.status === 'not_found') return { ok: true, answer: { ...nothing(a), identity: a.identity } }

  a.sources.forEach((s, i) => {
    if (!isHttpUrl(s.url)) errors.push(`sources.${i}.url: not an http(s) URL`)
  })
  if (a.website && !isHttpUrl(a.website)) errors.push('website: not an http(s) URL')
  const backed = new Set(a.sources.flatMap((s) => s.usedFor))
  for (const f of BASIC_FIELDS)
    if (clean(a[f]) && !backed.has(f)) errors.push(`${f}: no source lists it in "usedFor"; back it or set it to null`)
  a.stack.forEach((s, i) => {
    if (s.evidence.length === 0) errors.push(`stack.${i}: no evidence; drop it`)
    s.evidence.forEach((e, k) => {
      if (!isHttpUrl(e.url)) errors.push(`stack.${i}.evidence.${k}.url: not an http(s) URL`)
      if (!e.quote.trim()) errors.push(`stack.${i}.evidence.${k}.quote: quote the words that name it`)
    })
  })
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) }

  return {
    ok: true,
    answer: {
      ...a,
      website: clean(a.website, 500),
      product: clean(a.product),
      industry: clean(a.industry),
      productType: clean(a.productType),
      description: clean(a.description, DESCRIPTION_MAX),
      stack: a.stack.filter((s) => s.name.trim()).map((s) => ({ ...s, name: s.name.trim().slice(0, 60) }))
    }
  }
}

/** An answer without facts: for an ambiguous or unknown company nothing is stored but the explanation. */
function nothing(a: CompanyInfoAnswer): CompanyInfoAnswer {
  return {
    ...a,
    website: null,
    product: null,
    industry: null,
    productType: null,
    description: null,
    stack: [],
    sources: []
  }
}
