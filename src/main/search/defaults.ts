import type { Preferences, SearchCriteria } from '../../shared/search/request'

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

/**
 * Rules from the user's original brief. Written once into the profile (new database, or migration v7 of an
 * existing one) and edited in the UI after that; the search reads them only from the database.
 */
export const DEFAULT_CRITERIA: SearchCriteria = {
  hard: {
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
    excludedDomains: [
      'gambling / iGaming',
      'adult',
      'Web3-heavy',
      'employee monitoring / intrusive productivity surveillance'
    ],
    excludeUkraineLinkedCompanies: true,
    mustNotClaim: ['production ML experience', 'deep Python or Go', 'a completed university degree']
  },
  soft: {
    preferredRoles: [
      'Senior Frontend Engineer',
      'Senior Software Engineer with a large frontend scope',
      'Product Engineer or Fullstack Engineer with a substantial frontend share'
    ],
    allowNonSeniorTitles: true,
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
    ]
  }
}
