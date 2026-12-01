import type { CompanyInput, Insight, JobInput } from '../../shared/search/preferences'

/**
 * DEMO answer for the test adapter (no Codex call). Reads the records from the prompt and returns a clearly
 * marked profile: high ratings attract, low ratings repel. Never used with the real adapter.
 */
export function demoPreferenceAnswer(prompt: string): string {
  const kind = /^PROFILE: (company|job)/m.exec(prompt)?.[1] ?? 'company'
  const block = /<<<RECORDS\n([\s\S]*?)\nRECORDS>>>/.exec(prompt)?.[1] ?? '[]'
  const records = JSON.parse(block) as (CompanyInput | JobInput)[]
  const label = (r: CompanyInput | JobInput) => ('name' in r ? r.name : r.title)
  const high = records.filter((r) => (r.rating ?? 0) >= (kind === 'company' ? 3 : 4))
  const low = records.filter((r) => r.rating !== null && r.rating <= 2)
  const insight = (attitude: Insight['attitude'], rs: (CompanyInput | JobInput)[]): Insight[] =>
    rs.length
      ? [
          {
            statement: `DEMO: ${attitude === 'attracts' ? 'like' : 'unlike'} ${rs.map(label).join(', ')}`,
            attitude,
            supportingIds: rs.map((r) => r.id),
            explanation: 'DEMO: built by the test adapter from the ratings only.',
            confidence: 'high',
            gaps: ['DEMO data: no real analysis was made']
          }
        ]
      : []
  const common = { summary: `DEMO profile from ${records.length} record(s). Codex was not called.`, gaps: ['DEMO'] }
  return JSON.stringify(
    kind === 'company'
      ? {
          ...common,
          industries: insight('attracts', high),
          products: [],
          tasks: [],
          traits: insight('repels', low),
          directions: []
        }
      : {
          ...common,
          responsibilities: insight('attracts', high),
          productTasks: [],
          stack: [],
          ownership: [],
          team: [],
          workFormat: [],
          avoid: insight('repels', low)
        }
  )
}
