/**
 * DEMO answer for the test adapter (no Codex call, no web). Clearly marked, with demo.invalid sources.
 * A name containing "ambig" gives an ambiguous answer (until a candidate is picked), "unknown" a not-found one, to show those paths.
 */
export function demoCompanyInfoAnswer(prompt: string): string {
  const name = /"name": "([^"]*)"/.exec(prompt)?.[1] ?? 'Company'
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'company'
  const empty = {
    website: null,
    product: null,
    industry: null,
    productType: null,
    description: null,
    stack: [],
    sources: []
  }
  // Once the user picked one of the candidates (plan 7.17), the lookup finds that one.
  if (/ambig/i.test(name) && !prompt.includes('"chosenIdentity"'))
    return JSON.stringify({
      identity: {
        status: 'ambiguous',
        matchedName: null,
        explanation: `DEMO: "${name}" matches two different companies.`,
        candidates: [
          {
            name: `${name} Analytics (DEMO)`,
            website: `https://${slug}-analytics.demo.invalid`,
            note: 'DEMO: data tools'
          },
          { name: `${name} Foods (DEMO)`, website: `https://${slug}-foods.demo.invalid`, note: 'DEMO: food delivery' }
        ]
      },
      ...empty,
      unknowns: []
    })
  if (/unknown/i.test(name))
    return JSON.stringify({
      identity: { status: 'not_found', matchedName: null, explanation: 'DEMO: no such company.', candidates: [] },
      ...empty,
      unknowns: ['website', 'product', 'industry', 'productType', 'description']
    })
  const site = `https://${slug}.demo.invalid`
  return JSON.stringify({
    identity: {
      status: 'found',
      matchedName: name,
      explanation: 'DEMO: test adapter, Codex was not called.',
      candidates: []
    },
    website: site,
    product: `DEMO product of ${name}`,
    industry: 'DEMO industry',
    productType: 'SaaS (DEMO)',
    description: `DEMO: ${name} is a test record from the test adapter. It is not real information.`,
    stack: [],
    sources: [{ url: `${site}/about`, usedFor: ['website', 'product', 'industry', 'productType', 'description'] }],
    unknowns: ['stack']
  })
}
