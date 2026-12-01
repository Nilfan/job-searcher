import { z } from 'zod'

/**
 * Output of one search run. One zod schema gives:
 *  - TypeScript types (z.infer),
 *  - the JSON Schema passed to Codex as `outputSchema` (strict: every field required, no extra fields),
 *  - runtime validation of the model's answer before anything is stored.
 * Nullable fields use `.nullable()`, never `.optional()`, to keep the schema strict.
 */

const isoDateTime = z.string().describe('ISO 8601 date-time')
const url = z.string().describe('Absolute https URL')

export const Evidence = z.strictObject({
  url,
  /** Short verbatim fragment from the page, not a paraphrase. */
  quote: z.string(),
  checkedAt: isoDateTime
})

export const Liveness = z.strictObject({
  status: z.enum(['open_confirmed', 'unconfirmed', 'closed']),
  /** Why: e.g. listed on the employer ATS today, or "position filled" text. A 403 or empty page is NOT closed. */
  reason: z.string(),
  evidence: z.array(Evidence)
})

export const Location = z.strictObject({
  text: z.string(),
  country: z.string().nullable(),
  mode: z.enum(['office', 'hybrid', 'remote', 'unknown'])
})

export const CountryFit = z.strictObject({
  /** One entry per country from the user's preferences, judged independently. */
  country: z.string(),
  status: z.enum(['eligible', 'not_eligible', 'unclear']),
  /** Each reason names the concrete requirement, e.g. "Remote EMEA does not confirm Armenia". */
  reasons: z.array(z.string()),
  evidence: z.array(Evidence)
})

export const WorkAuthorization = z.strictObject({
  status: z.enum(['sponsors_visa', 'requires_existing_right_to_work', 'not_disclosed']),
  evidence: z.array(Evidence)
})

export const Salary = z.strictObject({
  min: z.number().nullable(),
  max: z.number().nullable(),
  currency: z.string().describe('ISO 4217, e.g. EUR'),
  period: z.enum(['year', 'month', 'day', 'hour']),
  component: z.enum(['base', 'bonus', 'equity', 'total_compensation', 'b2b_rate']),
  /** Country the amount applies to; never move a US range to Germany or Armenia. */
  country: z.string(),
  sourceKind: z.enum(['job_posting_range', 'company_salary_guide', 'employee_reported', 'estimate']),
  sourceUrl: url,
  quote: z.string(),
  checkedAt: isoDateTime
})

export const FrontendShare = z.strictObject({
  level: z.enum(['dominant', 'substantial', 'minor', 'nominal', 'unknown']),
  frameworks: z.array(z.string()),
  evidence: z.array(Evidence)
})

export const ProductFit = z.strictObject({
  domain: z.string(),
  /** Concrete screen or flow: what the user sees, what they decide, which frontend problem is behind it. Null if not found. */
  userScenario: z.string().nullable(),
  evidence: z.array(Evidence)
})

export const ExperienceMatch = z.strictObject({
  matches: z.array(z.strictObject({ requirement: z.string(), candidateExperience: z.string() })),
  /** Concrete missing requirements, e.g. "5+ years Go required". */
  gaps: z.array(z.string())
})

export const UkraineTies = z.strictObject({
  result: z.enum(['confirmed', 'no_evidence_found', 'unverified']),
  summary: z.string(),
  evidence: z.array(Evidence)
})

export const JobFinding = z.strictObject({
  company: z.string(),
  companyWebsite: url.nullable(),
  /** True when the company is on the "known" list and this is a new role there. */
  companyAlreadyKnown: z.boolean(),
  title: z.string(),
  /** Official employer or ATS URL, never an aggregator. */
  url,
  atsProvider: z.enum(['ashby', 'greenhouse', 'lever', 'smartrecruiters', 'workday', 'personio', 'other', 'unknown']),
  atsJobId: z.string().nullable(),
  locations: z.array(Location),
  liveness: Liveness,
  countryFits: z.array(CountryFit),
  workAuthorization: WorkAuthorization,
  salaries: z.array(Salary),
  /** Approximate tech stack of the role as stated in the posting (frameworks, languages, tools). */
  techStack: z.array(z.string()),
  frontendShare: FrontendShare,
  productFit: ProductFit,
  experienceMatch: ExperienceMatch,
  ukraineTies: UkraineTies,
  /** The model's suggestion only; the app recomputes the bucket with its own rules. */
  suggestedBucket: z.enum(['ready_to_apply', 'needs_answer', 'watch', 'excluded', 'liveness_unconfirmed']),
  summary: z.string()
})

export const RejectedCandidate = z.strictObject({
  company: z.string(),
  title: z.string().nullable(),
  url: url.nullable(),
  /** One sentence about the role itself (what the team builds), so the user can judge it without opening the link. */
  summary: z.string(),
  locations: z.array(z.string()),
  techStack: z.array(z.string()),
  reason: z.enum([
    'company_on_list',
    'already_seen',
    'seniority',
    'role_type',
    'frontend_nominal',
    'framework',
    'location',
    'work_authorization',
    'salary',
    'domain',
    'ukraine_ties',
    'closed',
    'other'
  ]),
  details: z.string()
})

export const SearchResult = z.strictObject({
  searchedAt: isoDateTime,
  queries: z.array(z.string()),
  jobs: z.array(JobFinding),
  rejected: z.array(RejectedCandidate),
  /** Anything the run could not do (blocked pages, limits), in plain words. */
  notes: z.string()
})

export type Evidence = z.infer<typeof Evidence>
export type Salary = z.infer<typeof Salary>
export type CountryFit = z.infer<typeof CountryFit>
export type JobFinding = z.infer<typeof JobFinding>
export type RejectedCandidate = z.infer<typeof RejectedCandidate>
export type SearchResult = z.infer<typeof SearchResult>

/** JSON Schema for Codex `outputSchema` / `--output-schema`. */
export function searchResultJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(SearchResult, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}
