import type { JobFinding } from '../../shared/search/result'

/**
 * DEMO answer for the test adapter (no Codex call, no web): the job from the prompt, "verified" with clearly
 * marked demo data, one country fit per candidate country. Never used with the real adapter.
 */
export function demoJobVerifyAnswer(prompt: string): string {
  const job = JSON.parse(/# The job to verify\n```json\n([\s\S]*?)\n```/.exec(prompt)?.[1] ?? '{}') as {
    url?: string
    title?: string
    company?: string
  }
  const countries = (/Countries \(judge each separately\): (.*)/.exec(prompt)?.[1] ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== 'not specified')
  const now = /checkedAt = (\S+)\./.exec(prompt)?.[1] ?? new Date().toISOString()
  const url = job.url ?? 'https://demo.invalid/jobs/verified'
  const ev = (quote: string) => [{ url, quote, checkedAt: now }]
  const finding: JobFinding = {
    company: job.company ?? 'Company (DEMO)',
    companyWebsite: 'https://company.demo.invalid',
    companyAlreadyKnown: false,
    title: job.title ?? 'Frontend Engineer',
    url,
    atsProvider: 'other',
    atsJobId: null,
    locations: [{ text: 'Berlin, Germany (DEMO)', country: 'Germany', mode: 'hybrid' }],
    liveness: { status: 'open_confirmed', reason: 'DEMO: verified by the test adapter', evidence: ev('DEMO: Apply') },
    countryFits: countries.map((country, i) => ({
      country,
      status: i === 0 ? 'eligible' : 'unclear',
      reasons: [i === 0 ? 'DEMO: hybrid in this country' : 'DEMO: not stated for this country'],
      evidence: i === 0 ? ev('DEMO: Berlin, hybrid') : []
    })),
    workAuthorization: { status: 'not_disclosed', evidence: [] },
    salaries: [],
    techStack: ['React', 'TypeScript (DEMO)'],
    frontendShare: { level: 'dominant', frameworks: ['React'], evidence: ev('DEMO: React and TypeScript') },
    productFit: { domain: 'DEMO domain', userScenario: null, evidence: [] },
    experienceMatch: {
      matches: [{ requirement: 'DEMO: React', candidateExperience: 'DEMO: not checked' }],
      gaps: ['DEMO: match was not checked']
    },
    posting: {
      level: 'Senior (DEMO)',
      team: 'DEMO team',
      responsibilities: ['DEMO: build the product UI'],
      conditions: ['DEMO: hybrid, 2 days in the office'],
      unknowns: ['salary']
    },
    countryTies: [],
    assessment: {
      interest: 'unknown',
      interestReasons: [],
      direction: { status: 'not_applicable', reason: '' },
      preferences: [],
      hardRules: [{ rule: 'DEMO: target role', status: 'met', reason: 'DEMO: frontend role' }]
    },
    suggestedBucket: 'watch',
    summary: 'DEMO: verified by the test adapter. Not real information.'
  }
  return JSON.stringify({ finding, notes: 'DEMO: Codex was not called.' })
}
