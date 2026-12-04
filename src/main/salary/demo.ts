/**
 * DEMO answer for the test adapter (no Codex call, no web). Clearly marked, with demo.invalid sources.
 * A title containing "staff" gives no usable data, to show that path; others get a comparable-role reference.
 */
export function demoSalaryAnswer(prompt: string): string {
  const title = /"title": "([^"]*)"/.exec(prompt)?.[1] ?? 'Engineer'
  const country = /Amounts must apply to: ([^,.\n]+)/.exec(prompt)?.[1]?.trim() ?? 'Germany'
  if (/staff/i.test(title))
    return JSON.stringify({
      outcome: 'insufficient',
      amounts: [],
      explanation: 'DEMO: no published pay for this role or comparable roles. Test adapter, Codex was not called.',
      unknowns: ['salary']
    })
  return JSON.stringify({
    outcome: 'found',
    amounts: [
      {
        basis: 'comparable_role',
        component: 'base',
        min: 70000,
        max: 85000,
        currency: 'EUR',
        period: 'year',
        country,
        level: 'Senior (DEMO)',
        comparison: `DEMO: same company, "${title}" in another team, ${country}`,
        sample: null,
        differences: 'DEMO: another team; same level and country',
        publishedAt: '2026',
        sourceUrl: 'https://company.demo.invalid/jobs/other',
        quote: 'DEMO: €70,000 – €85,000',
        confidence: 'medium'
      }
    ],
    explanation: 'DEMO: a comparable role of the same company. Test adapter, not real information.',
    unknowns: ['bonus', 'equity']
  })
}
