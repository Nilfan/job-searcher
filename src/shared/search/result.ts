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

/**
 * Stage 7: "open_confirmed" needs positive evidence; "unconfirmed" = the posting was read but nothing confirms it is
 * open; "source_unavailable" = the posting could not be opened (403, timeout, JavaScript-only page); "closed" needs
 * positive evidence that applications are no longer accepted.
 */
export const LIVENESS_STATUSES = ['open_confirmed', 'unconfirmed', 'source_unavailable', 'closed'] as const

export const Liveness = z.strictObject({
  status: z.enum(LIVENESS_STATUSES),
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

/**
 * Stage 7: facts of the posting for the job brief, read from the employer's own page. Only what the page says:
 * unknown values stay null or empty and are named in `unknowns`. No guessed frontend/backend percentage.
 */
export const PostingFacts = z.strictObject({
  /** Seniority as the posting states it (e.g. "Senior", "Staff"); null when not stated. */
  level: z.string().nullable(),
  /** Team or product area named in the posting; null when not stated. */
  team: z.string().nullable(),
  /** Main responsibilities, short, as the posting lists them. */
  responsibilities: z.array(z.string()),
  /** Stated conditions: contract type, hours, travel, on-site days, relocation, benefits that matter. */
  conditions: z.array(z.string()),
  /** Facts looked for in the posting and not found (e.g. "level", "salary", "team"). */
  unknowns: z.array(z.string())
})
export type PostingFacts = z.infer<typeof PostingFacts>
export const EMPTY_POSTING_FACTS: PostingFacts = {
  level: null,
  team: null,
  responsibilities: [],
  conditions: [],
  unknowns: []
}

export const ExperienceMatch = z.strictObject({
  matches: z.array(z.strictObject({ requirement: z.string(), candidateExperience: z.string() })),
  /** Concrete missing requirements, e.g. "5+ years Go required". */
  gaps: z.array(z.string())
})

/** Stage 8: the model's estimate of interest; never the user's stars and never a chance of being hired. */
export const INTEREST_LEVELS = ['high', 'medium', 'low', 'unknown'] as const
export const DIRECTION_MATCH = ['matches', 'partly', 'no', 'not_applicable'] as const
export const RULE_STATUSES = ['met', 'violated', 'unclear'] as const

/**
 * Stage 8: how this role relates to what the candidate asked for, as the model judged it. The app keeps the parts
 * apart: a violated hard rule drops the role whatever the interest; the interest only orders the roles that pass.
 */
export const ModelAssessment = z.strictObject({
  interest: z.enum(INTEREST_LEVELS),
  /** Short reasons for the interest level, each naming the concrete fact (product, tasks, stack, preference). */
  interestReasons: z.array(z.string()),
  /** The run's direction; "not_applicable" when there is none. */
  direction: z.strictObject({ status: z.enum(DIRECTION_MATCH), reason: z.string() }),
  /** Listed preferences and interest areas this role speaks for or against, by their id ("C1", "J2", "A1"). */
  preferences: z.array(z.strictObject({ id: z.string(), effect: z.enum(['supports', 'against']), reason: z.string() })),
  /** One entry per hard rule of the prompt (target roles, frameworks, seniority, role types, domains). */
  hardRules: z.array(z.strictObject({ rule: z.string(), status: z.enum(RULE_STATUSES), reason: z.string() }))
})
export type ModelAssessment = z.infer<typeof ModelAssessment>
export const EMPTY_MODEL_ASSESSMENT: ModelAssessment = {
  interest: 'unknown',
  interestReasons: [],
  direction: { status: 'not_applicable', reason: '' },
  preferences: [],
  hardRules: []
}

/** Kinds of company link that the country rule (Stage 3.8) looks for. */
export const COUNTRY_LINKS = ['origin', 'office', 'engineering_center'] as const

/**
 * Stage 3.8: whether the company has a link to one country from the user's exclusion list. "confirmed" needs
 * evidence (public corporate sources, with dates) and names the confirmed kinds of link; anything else is
 * "no_evidence_found" or "unverified", which never excludes a company.
 */
export const CountryTie = z.strictObject({
  /** ISO 3166-1 alpha-2 code of the checked country, as given in the rule. */
  country: z.string(),
  result: z.enum(['confirmed', 'no_evidence_found', 'unverified']),
  /** Confirmed kinds of link; empty unless "confirmed". Empty for evidence kept from before Stage 3.8. */
  links: z.array(z.enum(COUNTRY_LINKS)),
  summary: z.string(),
  evidence: z.array(Evidence)
})
export type CountryTie = z.infer<typeof CountryTie>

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
  /** Stage 7: brief facts of the posting (level, team, responsibilities, conditions, unknowns). */
  posting: PostingFacts,
  /** One entry per country of the exclusion rule, in its order; empty when the rule is off. */
  countryTies: z.array(CountryTie),
  /** Stage 8: interest, direction, preferences and hard rules, as the model judged them. */
  assessment: ModelAssessment,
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
    'company_country',
    // Stage 8: breaks a hard rule of the candidate (set by the app from the role's assessment, or by the model).
    'hard_rule',
    'closed',
    'other',
    // Plan 5.1: the run already had its limit of new matching jobs; set by the app, kept in Dropped jobs.
    'over_limit'
  ]),
  details: z.string()
})

/** Stage 6: the two ways a batch discovers roles; both belong to one search. */
export const DISCOVERY_PATHS = ['jobs_to_employers', 'companies_to_roles'] as const
export const DIRECTION_OUTCOMES = ['productive', 'nothing_found', 'exhausted', 'unsuitable'] as const

/** A direction a batch actually worked on (in automatic mode too: the concrete direction, not "automatic"). */
export const BatchDirection = z.strictObject({
  text: z.string(),
  path: z.enum(DISCOVERY_PATHS),
  /** "exhausted": nothing more to find there within the rules; "unsuitable": this path does not fit the direction. */
  outcome: z.enum(DIRECTION_OUTCOMES),
  reason: z.string()
})

/** Stage 6: what one research batch did, beyond the roles it reports. */
export const BatchReport = z.strictObject({
  directions: z.array(BatchDirection),
  /** Employers whose careers pages or roles were actually looked at in this batch. */
  employersReviewed: z.array(z.string()),
  /** What stayed unknown (blocked pages, missing facts). */
  unknowns: z.array(z.string()),
  /** False: nothing more can be found within the confirmed wishes, areas and rules. */
  moreToSearch: z.boolean(),
  /** What the next batch would explore; empty when moreToSearch is false. */
  next: z.string(),
  /**
   * Stage 8: companies that fit the candidate's direction, preferences or areas but have no matching open role now.
   * Kept for watching, apart from the jobs. Never a blacklisted company.
   */
  watchCompanies: z.array(z.strictObject({ company: z.string(), website: z.string().nullable(), reason: z.string() }))
})

/** The answer of one research batch (Stage 6). A run is one or more batches in one Codex thread. */
export const SearchResult = z.strictObject({
  searchedAt: isoDateTime,
  queries: z.array(z.string()),
  jobs: z.array(JobFinding),
  rejected: z.array(RejectedCandidate),
  /** Anything the run could not do (blocked pages, limits), in plain words. */
  notes: z.string(),
  batch: BatchReport
})

export type Evidence = z.infer<typeof Evidence>
export type Salary = z.infer<typeof Salary>
export type CountryFit = z.infer<typeof CountryFit>
export type JobFinding = z.infer<typeof JobFinding>
export type RejectedCandidate = z.infer<typeof RejectedCandidate>
export type SearchResult = z.infer<typeof SearchResult>
export type BatchDirection = z.infer<typeof BatchDirection>
export type BatchReport = z.infer<typeof BatchReport>

/**
 * A finding stored before Stage 3.8 has `ukraineTies` instead of `countryTies`: it becomes the Ukraine entry, with
 * its result, summary and evidence kept and no kind of link (the old check did not record one). The migration
 * rewrites stored rows the same way; this keeps any row it missed readable.
 */
export function upgradeStoredFinding(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  // Stage 7: findings stored before it have no posting facts: everything about the posting is unknown.
  // Stage 8: nor an assessment: the interest is unknown and nothing was judged.
  const withPosting = {
    ...value,
    ...('posting' in value ? {} : { posting: EMPTY_POSTING_FACTS }),
    ...('assessment' in value ? {} : { assessment: EMPTY_MODEL_ASSESSMENT })
  }
  const { ukraineTies, ...rest } = withPosting as Record<string, unknown>
  if (ukraineTies === undefined || 'countryTies' in rest) return withPosting
  const t = ukraineTies && typeof ukraineTies === 'object' ? (ukraineTies as Record<string, unknown>) : null
  return {
    ...rest,
    countryTies: t
      ? [{ country: 'UA', result: t.result, links: [], summary: t.summary ?? '', evidence: t.evidence ?? [] }]
      : []
  }
}

/** A finding read from the database (any version). */
export const StoredJobFinding = z.preprocess(upgradeStoredFinding, JobFinding)

/** Drop reasons stored before Stage 3.8. */
export function upgradeRejectedReason(reason: string): string {
  return reason === 'ukraine_ties' ? 'company_country' : reason
}

/** JSON Schema for Codex `outputSchema` / `--output-schema`. */
export function searchResultJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(SearchResult, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}
