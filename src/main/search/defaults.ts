import type { CompanyListEntry, Preferences, SearchCriteria } from '../../shared/search/request'

/** Initial values from the user's brief. Preferences and companies are stored in SQLite and edited in the UI. */

export const DEFAULT_PREFERENCES: Preferences = {
  countries: ['Germany', 'Armenia'],
  minSalary: 100_000,
  currency: 'EUR',
  wishes: [
    'Senior Frontend Engineer, or Senior Software / Product / Fullstack Engineer with a large frontend share.',
    'Germany: employment after relocation (office, hybrid, or remote within Germany). I pay for relocation myself; a relocation package is not needed.',
    'Armenia: fully remote from Armenia (direct employment, EOR or B2B).',
    'Germany and Armenia are separate scenarios; do not mix them.',
    'Products I like: observability, tracing, error tracking, LLM evaluation, feature flags and A/B testing, databases and data tools, data quality, developer tools, AdTech/MarTech, complex B2B SaaS, visual editors.'
  ].join('\n')
}

export const DEFAULT_CRITERIA: SearchCriteria = {
  preferredRoles: [
    'Senior Frontend Engineer',
    'Senior Software Engineer with a large frontend scope',
    'Product Engineer or Fullstack Engineer with a substantial frontend share'
  ],
  allowNonSeniorTitles: true,
  requiredFrameworksAnyOf: ['React', 'Angular'],
  excludedSeniority: ['Staff', 'Principal', 'Engineering Manager'],
  excludedRoleTypes: [
    'backend-dominant',
    'ML-dominant',
    'infrastructure-dominant',
    'Vue-only',
    'Svelte-only',
    'mobile-first',
    'WordPress/PHP-centric',
    'frontend mentioned only formally'
  ],
  interestingDomains: [
    'observability, tracing, error tracking',
    'LLM evaluation and experimentation',
    'feature flags and A/B testing',
    'databases and data tools',
    'data quality',
    'developer tools',
    'AdTech / MarTech',
    'complex B2B SaaS',
    'visual editors'
  ],
  excludedDomains: [
    'gambling / iGaming',
    'adult',
    'Web3-heavy',
    'employee monitoring / intrusive productivity surveillance'
  ],
  mustNotClaim: [
    'production ML experience',
    'deep Python or Go',
    'a completed university degree',
    'any skill that is not in the resume'
  ],
  excludeUkraineLinkedCompanies: true
}

export const DEFAULT_COMPANIES: CompanyListEntry[] = [
  { name: 'Langfuse', status: 'rejected', reason: 'Rejected' },
  { name: 'PostHog', status: 'rejected', reason: 'Rejected' },
  { name: 'Dash0', status: 'rejected', reason: 'Rejected' },
  { name: 'Grafana', status: 'excluded', reason: 'Possible past rejection; excluded until changed manually' },
  { name: 'Peec AI', status: 'known', reason: 'Already on the list; not a new company' },
  {
    name: 'Peak AI',
    status: 'needs_clarification',
    reason: 'Name variant from correspondence; do not merge with Peec AI'
  },
  { name: 'Ashby', status: 'excluded', reason: 'Already considered; exclude from new results' },
  { name: 'HBase', status: 'needs_clarification', reason: 'Ambiguous name from correspondence' },
  { name: 'SumUp', status: 'excluded', reason: 'Office / team in Kyiv found' },
  { name: 'n8n', status: 'excluded', reason: 'Engineering hiring in Ukraine found' },
  ...['QuantCo', 'Almedia', 'Hawk', 'Ingestro', 'NetBird', 'Wolt', 'Emidat', 'Personio', 'Langdock'].map(
    (name): CompanyListEntry => ({ name, status: 'known', reason: 'From a previous selection' })
  )
]
