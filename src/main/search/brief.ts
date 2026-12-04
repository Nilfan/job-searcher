import type { JobBrief, Source } from '../../shared/search/records'
import type { JobFinding } from '../../shared/search/result'

const uniq = (items: string[]) => [...new Set(items.map((s) => s.trim()).filter(Boolean))]

/**
 * A brief built only from a stored search finding: no web request, nothing guessed.
 * Stage 7: level, team, responsibilities and conditions come from the posting facts the search read on the
 * employer's page; what the posting does not say stays unknown, with the facts the search named as unknown.
 * Autonomy is never inferred. Salary is not part of the brief; it is stored as salary facts.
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
    level: finding.posting.level?.trim() || null,
    techStack: uniq(finding.techStack),
    product: finding.productFit.domain.trim() || null,
    team: finding.posting.team?.trim() || null,
    responsibilities: uniq(finding.posting.responsibilities),
    frontendTasks: finding.productFit.userScenario ? [finding.productFit.userScenario] : [],
    frontendBackend: finding.frontendShare,
    autonomy: null,
    // Requirements the search compared with the resume: the met ones and the missing ones.
    requirements: uniq([...finding.experienceMatch.matches.map((m) => m.requirement), ...finding.experienceMatch.gaps]),
    conditions: uniq(finding.posting.conditions),
    sources,
    briefedAt,
    unknowns: [],
    origin: 'finding'
  }
  // Empty fields, then anything else the search looked for in the posting and did not find (e.g. salary).
  brief.unknowns = uniq([...unknownFields(brief), ...finding.posting.unknowns])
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
