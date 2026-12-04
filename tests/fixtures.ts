import type { CompanyListEntry } from '../src/shared/search/request'
import type { BatchReport, JobFinding, SearchResult } from '../src/shared/search/result'

export const NOW = '2026-12-01T09:00:00.000Z'
const ev = { url: 'https://jobs.example.com/1', quote: 'We use React and TypeScript', checkedAt: NOW }

/** DEMO data for tests only, not a real vacancy. */
export function makeJob(overrides: Partial<JobFinding> = {}): JobFinding {
  return {
    company: 'Example GmbH (DEMO)',
    companyWebsite: null,
    companyAlreadyKnown: false,
    title: 'Senior Frontend Engineer',
    url: 'https://jobs.ashbyhq.com/example/123',
    atsProvider: 'ashby',
    atsJobId: '123',
    locations: [{ text: 'Berlin', country: 'Germany', mode: 'hybrid' }],
    liveness: { status: 'open_confirmed', reason: 'Listed on the Ashby board', evidence: [ev] },
    countryFits: [
      { country: 'Germany', status: 'eligible', reasons: ['Hybrid in Berlin'], evidence: [ev] },
      { country: 'Armenia', status: 'unclear', reasons: ['Remote EMEA does not confirm Armenia'], evidence: [] }
    ],
    workAuthorization: { status: 'not_disclosed', evidence: [] },
    salaries: [
      {
        min: 90000,
        max: 110000,
        currency: 'EUR',
        period: 'year',
        component: 'base',
        country: 'Germany',
        sourceKind: 'job_posting_range',
        sourceUrl: 'https://jobs.ashbyhq.com/example/123',
        quote: '€90,000 – €110,000',
        checkedAt: NOW
      }
    ],
    techStack: ['React', 'TypeScript', 'D3'],
    frontendShare: { level: 'dominant', frameworks: ['React'], evidence: [ev] },
    productFit: {
      domain: 'observability',
      userScenario: 'Trace waterfall: the user finds the slow span',
      evidence: [ev]
    },
    experienceMatch: { matches: [{ requirement: 'React', candidateExperience: '7+ years' }], gaps: [] },
    posting: {
      level: 'Senior',
      team: 'Tracing UI',
      responsibilities: ['Build the trace waterfall'],
      conditions: ['Hybrid, 2 days in Berlin'],
      unknowns: []
    },
    countryTies: [],
    assessment: {
      interest: 'high',
      interestReasons: ['Observability UI'],
      direction: { status: 'matches', reason: 'Frontend for developer tools' },
      preferences: [],
      hardRules: [{ rule: 'Target roles', status: 'met', reason: 'Frontend engineer' }]
    },
    suggestedBucket: 'needs_answer',
    summary: 'Strong frontend role; work authorization not disclosed.',
    ...overrides
  }
}

/** A batch report (Stage 6). By default the batch says nothing more can be found, so a run is one batch. */
export function makeBatch(overrides: Partial<BatchReport> = {}): BatchReport {
  return {
    directions: [
      { text: 'Observability UIs', path: 'jobs_to_employers', outcome: 'productive', reason: 'Found matching roles' }
    ],
    employersReviewed: ['Example GmbH (DEMO)'],
    unknowns: [],
    moreToSearch: false,
    next: '',
    watchCompanies: [],
    ...overrides
  }
}

export function makeResult(jobs: JobFinding[] = [makeJob()], batch: Partial<BatchReport> = {}): SearchResult {
  return {
    searchedAt: NOW,
    queries: ['senior frontend react berlin'],
    jobs,
    rejected: [],
    notes: '',
    batch: makeBatch(batch)
  }
}

/** A status list like the one earlier versions seeded, as stored before plan 3.10 (status + reason rows). */
export const LEGACY_COMPANIES: { name: string; status: string; reason: string }[] = [
  { name: 'Langfuse', status: 'rejected', reason: 'Rejected' },
  { name: 'Grafana', status: 'excluded', reason: 'Excluded until changed manually' },
  { name: 'Peec AI', status: 'known', reason: 'Already on the list; not a new company' },
  { name: 'Peak AI', status: 'needs_clarification', reason: 'Name variant; do not merge with Peec AI' }
]

/** The same list as the search prompt gets it after plan 3.10: no reasons, ambiguity as a separate mark. */
export const LIST_COMPANIES: CompanyListEntry[] = [
  { name: 'Langfuse', status: 'rejected' },
  { name: 'Grafana', status: 'excluded' },
  { name: 'Peec AI', status: 'known' },
  { name: 'Peak AI', status: 'known', ambiguousName: true }
]
