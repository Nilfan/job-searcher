import {
  NEGATIVE_UP_TO,
  POSITIVE_FROM,
  type CompanyInput,
  type JobInput,
  type Preference
} from '../../shared/search/preferences'

/**
 * DEMO answer for the test adapter (no Codex call). Reads the records from the prompt and returns clearly
 * marked cards: highly rated records → one "more" card, low-rated → one "less" card. Records with only a name
 * are never cited. Never used with the real adapter.
 */
export function demoPreferenceAnswer(prompt: string): string {
  const kind = /^PROFILE: (company|job)/m.exec(prompt)?.[1] === 'job' ? 'job' : 'company'
  const block = /<<<RECORDS\n([\s\S]*?)\nRECORDS>>>/.exec(prompt)?.[1] ?? '[]'
  const records = (JSON.parse(block) as (CompanyInput | JobInput)[]).filter((r) => !r.onlyName)
  const label = (r: CompanyInput | JobInput) => ('name' in r ? r.name : r.title)
  const high = records.filter((r) => r.rating !== null && r.rating >= POSITIVE_FROM[kind])
  const low = records.filter((r) => r.rating !== null && r.rating <= NEGATIVE_UP_TO[kind])
  const card = (direction: Preference['direction'], rs: (CompanyInput | JobInput)[], counter: typeof rs) =>
    rs.length
      ? [
          {
            title: `DEMO: ${direction === 'more' ? 'like' : 'unlike'} ${rs.map(label).join(', ')}`,
            conclusion: `DEMO: ${direction === 'more' ? 'suggest more' : 'lower the priority of'} records like these.`,
            direction,
            aspect: 'other',
            explanation: 'DEMO: built by the test adapter from the ratings only.',
            supportingIds: rs.map((r) => r.id),
            counterIds: counter.map((r) => r.id),
            confidence: 'high',
            tentative: false,
            caveats: ['DEMO data: no real analysis was made']
          }
        ]
      : []
  // Stage 3.7: only the places the user's own preferences leave free.
  const limit = Number(/Return from 1 to (\d+) preferences/.exec(prompt)?.[1] ?? 10)
  return JSON.stringify({
    summary: records.length
      ? `DEMO profile from ${records.length} described record(s). Codex was not called.`
      : 'DEMO: no record has facts or a note, so there is nothing to conclude. Codex was not called.',
    preferences: [...card('more', high, low), ...card('less', low, high)].slice(0, limit),
    gaps: ['DEMO']
  })
}
