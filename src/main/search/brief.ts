import type { JobBrief, Source } from '../../shared/search/records'
import type { JobFinding } from '../../shared/search/result'

const uniq = (items: string[]) => [...new Set(items.map((s) => s.trim()).filter(Boolean))]

/**
 * A brief built only from a stored search finding: no web request, nothing guessed.
 * Fields the finding does not cover (level, team, responsibilities, autonomy, conditions) stay unknown.
 * Salary is not part of the brief; it is stored as salary facts.
 */
export function briefFromFinding(finding: JobFinding, briefedAt: string): JobBrief {
  const evidence = [
    ...finding.liveness.evidence,
    ...finding.countryFits.flatMap((c) => c.evidence),
    ...finding.frontendShare.evidence,
    ...finding.productFit.evidence
  ]
  const sources: Source[] = []
  const seen = new Set<string>()
  for (const s of [{ url: finding.url, checkedAt: evidence[0]?.checkedAt ?? briefedAt }, ...evidence]) {
    if (seen.has(s.url)) continue
    seen.add(s.url)
    sources.push({ url: s.url, checkedAt: s.checkedAt })
  }

  const brief: JobBrief = {
    role: finding.title.trim() || null,
    locations: finding.locations,
    level: null,
    techStack: uniq(finding.techStack),
    product: finding.productFit.domain.trim() || null,
    team: null,
    responsibilities: [],
    frontendTasks: finding.productFit.userScenario ? [finding.productFit.userScenario] : [],
    frontendBackend: finding.frontendShare,
    autonomy: null,
    // Requirements the search compared with the resume: the met ones and the missing ones.
    requirements: uniq([...finding.experienceMatch.matches.map((m) => m.requirement), ...finding.experienceMatch.gaps]),
    conditions: [],
    sources,
    briefedAt,
    unknowns: [],
    origin: 'finding'
  }
  brief.unknowns = unknownFields(brief)
  return brief
}

/** Fields of a brief that hold no information. */
export function unknownFields(b: JobBrief): string[] {
  const out: string[] = []
  for (const key of ['role', 'level', 'product', 'team', 'autonomy'] as const) if (b[key] === null) out.push(key)
  for (const key of [
    'locations',
    'techStack',
    'responsibilities',
    'frontendTasks',
    'requirements',
    'conditions'
  ] as const)
    if (b[key].length === 0) out.push(key)
  if (b.frontendBackend.level === 'unknown') out.push('frontendBackend')
  return out
}
