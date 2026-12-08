import { sql } from 'drizzle-orm'
import {
  check,
  customType,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'
import { COMPANY_LIST_STATUSES, type CompanyStatusSource } from '../../shared/search/request'
import {
  ASSESSMENT_CONFIRMATION,
  ASSESSMENT_FIT,
  ASSESSMENT_INTEREST,
  COMPANY_ORIGINS,
  COMPANY_RATINGS,
  CONFIDENCE,
  DIRECTION_MODES,
  JOB_RATINGS,
  JOB_VALIDITY,
  PROFILE_KINDS,
  RESEARCH_STAGES,
  SALARY_COMPONENTS,
  SALARY_KINDS,
  SALARY_PERIODS,
  STEP_STATUSES,
  sqlIn,
  type CompanyOrigin,
  type JobValidity,
  type ProfileKind,
  type ValiditySource
} from '../../shared/search/records'
import { JOB_STATUSES, type JobStatus, type RunStatus, type ScheduleKind, type StopReason } from '../../shared/types'
import { PREFERENCE_DIRECTIONS, type PreferenceDirection } from '../../shared/search/preference-constants'

/**
 * The database schema, as Drizzle tables. It describes exactly what the frozen migrations v1–v8 (legacy.ts)
 * built, and every later change is a Drizzle migration generated from this file (`npm run db:generate`).
 * tests/db-schema.test.ts fails if this file and a migrated database drift apart.
 *
 * JSON columns are TEXT; `json<T>()` parses them, and a broken value reads as null instead of crashing.
 * Values that need validation (briefs, facts) are checked with their zod schema when mapped.
 */

/** A JSON value in a TEXT column. Unparsable text reads as null. */
const json = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => 'text',
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => {
      try {
        return JSON.parse(value) as T
      } catch {
        return null as T
      }
    }
  })(name)

/** CHECK (column IN (...)), optionally allowing NULL. Values are app constants, never user input. */
const oneOf = (column: string, values: readonly (string | number)[], nullable = false) =>
  sql.raw(`${nullable ? `${column} IS NULL OR ` : ''}${column} IN (${sqlIn(values)})`)

export const profile = sqliteTable(
  'profile',
  {
    id: integer('id').primaryKey(),
    resumeFileName: text('resume_file_name'),
    resumeText: text('resume_text'),
    resumeUploadedAt: text('resume_uploaded_at'),
    countries: json<string[]>('countries_json').notNull(),
    minSalary: real('min_salary'),
    currency: text('currency').notNull(),
    wishes: text('wishes').notNull(),
    updatedAt: text('updated_at').notNull(),
    resumeEditedAt: text('resume_edited_at'),
    criteria: json<unknown>('criteria_json'),
    /** Plan 7.10: "Interesting product domains" saved before the field was removed. History only, never sent. */
    retiredDomains: json<string[]>('retired_domains_json').notNull().default([]),
    /** Plan 7.10: retired domains still offered as interest areas (not yet added or dismissed by the user). */
    domainsToOffer: json<string[]>('domains_to_offer_json').notNull().default([]),
    /** Plan 9.1: the resume summary for the search, made by the model on request and edited by the user. */
    resumeSummaryText: text('resume_summary_text'),
    /** Hash of the resume text the summary was made from (or last marked current with); differs = outdated. */
    resumeSummarySource: text('resume_summary_source'),
    /** When the model made it; null = written by hand. */
    resumeSummaryCreatedAt: text('resume_summary_created_at'),
    resumeSummaryEditedAt: text('resume_summary_edited_at'),
    resumeSummaryModel: text('resume_summary_model'),
    resumeSummaryEffort: text('resume_summary_effort')
  },
  () => [check('profile_single_row', sql.raw('id = 1'))]
)

export const companies = sqliteTable(
  'companies',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull().unique(),
    /** Interaction status (plan 3.10); every company starts as "known". */
    status: text('status').$type<(typeof COMPANY_LIST_STATUSES)[number]>().notNull().default('known'),
    /** Reason typed for a status before plan 3.10: history only, not shown as a field and not sent to searches. */
    reason: text('reason').notNull().default(''),
    /** Who set `status`: the user ("manual") or the rule over job statuses ("jobs"); null = initial "known". */
    statusSource: text('status_source').$type<CompanyStatusSource>(),
    /** Ambiguous name (formerly the "needs_clarification" status): never merged with similar names. */
    nameAmbiguous: integer('name_ambiguous', { mode: 'boolean' }).notNull().default(false),
    website: text('website'),
    product: text('product'),
    industry: text('industry'),
    productType: text('product_type'),
    /** 2–3 plain sentences: what the product does and for whom (Stage 3.6). */
    description: text('description'),
    /** Outcome of the last basic-information fill (LastFill); null = never filled. Not the card's completeness. */
    basicInfo: json<unknown>('basic_info_json'),
    /**
     * Stage 8: kept for watching: a search found the company fitting, but with no matching open role
     * (CompanyWatch); null = not watched. Cleared when a job of the company is stored.
     */
    watch: json<unknown>('watch_json'),
    facts: json<unknown>('facts_json')
      .notNull()
      .default({ tasks: [], stack: [], hiringGeography: [], sources: [], unknowns: [] }),
    factsUpdatedAt: text('facts_updated_at'),
    note: text('note'),
    rating: integer('rating'),
    feedbackUpdatedAt: text('feedback_updated_at'),
    origin: text('origin').$type<CompanyOrigin>().notNull(),
    isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    index('companies_status')
      .on(t.status)
      .where(sql`${t.status} <> 'known'`),
    check('companies_status_check', oneOf('status', COMPANY_LIST_STATUSES)),
    check('companies_status_source_check', oneOf('status_source', ['manual', 'jobs'], true)),
    check('companies_rating_check', oneOf('rating', COMPANY_RATINGS, true)),
    check('companies_origin_check', oneOf('origin', COMPANY_ORIGINS))
  ]
)

export const researchSeries = sqliteTable('research_series', {
  id: integer('id').primaryKey(),
  startedAt: text('started_at').notNull(),
  note: text('note').notNull().default('')
})

export const searchRuns = sqliteTable('search_runs', {
  id: integer('id').primaryKey(),
  status: text('status').$type<RunStatus>().notNull(),
  adapter: text('adapter').$type<'codex' | 'claude' | 'fake'>().notNull(),
  model: text('model'),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  error: text('error'),
  notes: text('notes'),
  queries: json<string[]>('queries_json').notNull().default([]),
  rejected: json<unknown[]>('rejected_json').notNull().default([]),
  rawOutput: text('raw_output'),
  trigger: text('trigger').$type<'manual' | 'schedule'>().notNull().default('manual'),
  prompt: text('prompt'),
  seriesId: integer('series_id').references(() => researchSeries.id),
  /** Stage 6: why the run stopped (StopReason); null for older runs. */
  stopReason: text('stop_reason').$type<StopReason>()
})

export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey(),
    /** Display name as found; the stable link is companyId. */
    company: text('company').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    normalizedUrl: text('normalized_url').notNull().unique(),
    atsProvider: text('ats_provider'),
    atsJobId: text('ats_job_id'),
    techStack: json<string[]>('tech_stack_json').notNull(),
    finding: json<unknown>('finding_json').notNull(),
    userStatus: text('user_status').$type<JobStatus>(),
    appliedAt: text('applied_at'),
    rejectedAt: text('rejected_at'),
    isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
    firstSeenAt: text('first_seen_at').notNull(),
    lastSeenAt: text('last_seen_at').notNull(),
    addedManually: integer('added_manually', { mode: 'boolean' }).notNull().default(false),
    companyId: integer('company_id').references(() => companies.id),
    rating: integer('rating'),
    note: text('note'),
    feedbackUpdatedAt: text('feedback_updated_at'),
    validity: text('validity').$type<JobValidity>().notNull().default('unchecked'),
    /** "user": set by hand; a search keeps it unless the posting gives positive evidence (open or closed). */
    validitySource: text('validity_source').$type<ValiditySource>().notNull().default('search'),
    validityReason: text('validity_reason'),
    validityCheckedAt: text('validity_checked_at'),
    brief: json<unknown>('brief_json'),
    briefUpdatedAt: text('brief_updated_at'),
    /** Stage 7: outcome of the last salary research (SalaryResearch); null = never researched. Not a salary. */
    salaryResearch: json<unknown>('salary_research_json'),
    /** Plan 4.8: added by URL (JobImportOrigin: the given link, official page, account and model); null otherwise. */
    importOrigin: json<unknown>('import_origin_json'),
    /** Plan 4.8: normalized link the user gave, so adding the same link again finds this job. */
    sourceNormalizedUrl: text('source_normalized_url')
  },
  (t) => [
    index('jobs_source_url').on(t.sourceNormalizedUrl),
    uniqueIndex('jobs_ats')
      .on(t.atsProvider, t.atsJobId)
      .where(sql`${t.atsJobId} IS NOT NULL`),
    index('jobs_company').on(t.companyId),
    check('jobs_user_status_check', oneOf('user_status', JOB_STATUSES, true)),
    check('jobs_rating_check', oneOf('rating', JOB_RATINGS, true)),
    check('jobs_validity_check', oneOf('validity', JOB_VALIDITY)),
    check('jobs_validity_source_check', oneOf('validity_source', ['search', 'user']))
  ]
)

export const runJobs = sqliteTable(
  'run_jobs',
  {
    runId: integer('run_id')
      .notNull()
      .references(() => searchRuns.id),
    jobId: integer('job_id')
      .notNull()
      .references(() => jobs.id),
    change: text('change').$type<'new' | 'seen'>().notNull(),
    /** Stage 6: significant changes of a job found again (JobUpdate[]); empty when nothing changed. */
    updates: json<unknown[]>('updates_json').notNull().default([])
  },
  (t) => [primaryKey({ columns: [t.runId, t.jobId] }), check('run_jobs_change_check', oneOf('change', ['new', 'seen']))]
)

export const schedules = sqliteTable(
  'schedules',
  {
    id: integer('id').primaryKey(),
    kind: text('kind').$type<ScheduleKind>().notNull(),
    dates: json<string[]>('dates_json').notNull().default([]),
    weekdays: json<number[]>('weekdays_json').notNull().default([]),
    time: text('time').notNull(),
    anchorDate: text('anchor_date'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    lastHandledAt: text('last_handled_at').notNull(),
    lastResult: text('last_result'),
    lastResultAt: text('last_result_at'),
    lastRunId: integer('last_run_id'),
    runIfRecent: integer('run_if_recent', { mode: 'boolean' }).notNull().default(false)
  },
  () => [check('schedules_kind_check', oneOf('kind', ['dates', 'weekly', 'biweekly']))]
)

export const droppedJobs = sqliteTable('dropped_jobs', {
  id: integer('id').primaryKey(),
  key: text('key').notNull().unique(),
  company: text('company').notNull(),
  title: text('title'),
  url: text('url'),
  reason: text('reason').notNull(),
  details: text('details').notNull(),
  summary: text('summary').notNull().default(''),
  locations: json<string[]>('locations_json').notNull().default([]),
  techStack: json<string[]>('tech_stack_json').notNull().default([]),
  finding: json<unknown>('finding_json'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  timesSeen: integer('times_seen').notNull().default(1),
  lastRunId: integer('last_run_id'),
  restoredJobId: integer('restored_job_id'),
  restoredAt: text('restored_at')
})

export const salaryFacts = sqliteTable(
  'salary_facts',
  {
    id: integer('id').primaryKey(),
    jobId: integer('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<(typeof SALARY_KINDS)[number]>().notNull(),
    component: text('component').$type<(typeof SALARY_COMPONENTS)[number]>().notNull(),
    min: real('min'),
    max: real('max'),
    currency: text('currency').notNull(),
    period: text('period').$type<(typeof SALARY_PERIODS)[number]>().notNull(),
    country: text('country').notNull(),
    level: text('level'),
    sources: json<{ url: string; checkedAt: string }[]>('sources_json').notNull().default([]),
    quote: text('quote').notNull().default(''),
    checkedAt: text('checked_at').notNull(),
    confidence: text('confidence').$type<(typeof CONFIDENCE)[number]>(),
    /** Stage 7: what a researched amount is compared with (SalaryBasisNote); null for amounts from a posting. */
    basis: json<unknown>('basis_json'),
    origin: text('origin').$type<'finding' | 'research'>().notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    index('salary_facts_job').on(t.jobId),
    index('salary_facts_company').on(t.companyId),
    check('salary_facts_kind_check', oneOf('kind', SALARY_KINDS)),
    check('salary_facts_component_check', oneOf('component', SALARY_COMPONENTS)),
    check('salary_facts_period_check', oneOf('period', SALARY_PERIODS)),
    check('salary_facts_confidence_check', oneOf('confidence', CONFIDENCE, true)),
    check('salary_facts_origin_check', oneOf('origin', ['finding', 'research'])),
    check('salary_facts_owner_check', sql.raw('job_id IS NOT NULL OR company_id IS NOT NULL'))
  ]
)

/** One counter per preference-profile kind; a profile built at an older revision is outdated. */
export const feedbackRevisions = sqliteTable(
  'feedback_revisions',
  {
    kind: text('kind').$type<ProfileKind>().primaryKey(),
    revision: integer('revision').notNull().default(0),
    /**
     * Stage 3.7: revision of the effective preference set of this kind (cards on/off/deleted, the user's own
     * preferences, a new build or a clean-up). A search prompt prepared at another revision is outdated.
     */
    setRevision: integer('set_revision').notNull().default(0)
  },
  () => [check('feedback_revisions_kind_check', oneOf('kind', PROFILE_KINDS))]
)

/** Stage 3.7: preferences the user wrote; kept apart from model output, never rewritten by a build. */
export const customPreferences = sqliteTable(
  'custom_preferences',
  {
    id: integer('id').primaryKey(),
    kind: text('kind').$type<ProfileKind>().notNull(),
    text: text('text').notNull(),
    direction: text('direction').$type<PreferenceDirection>().notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    index('custom_preferences_kind').on(t.kind),
    check('custom_preferences_kind_check', oneOf('kind', PROFILE_KINDS)),
    check('custom_preferences_direction_check', oneOf('direction', PREFERENCE_DIRECTIONS)),
    check('custom_preferences_enabled_check', oneOf('enabled', [0, 1]))
  ]
)

/**
 * Stage 3.7: generated cards the user deleted, by title key. Hidden in the version they came from and dropped
 * from later builds, so a rebuild never brings the same conclusion back unnoticed. Cleared with the profile.
 */
export const dismissedPreferences = sqliteTable(
  'dismissed_preferences',
  {
    id: integer('id').primaryKey(),
    kind: text('kind').$type<ProfileKind>().notNull(),
    titleKey: text('title_key').notNull(),
    title: text('title').notNull(),
    conclusion: text('conclusion').notNull(),
    dismissedAt: text('dismissed_at').notNull()
  },
  (t) => [
    unique('dismissed_preferences_kind_key').on(t.kind, t.titleKey),
    check('dismissed_preferences_kind_check', oneOf('kind', PROFILE_KINDS))
  ]
)

export const preferenceProfiles = sqliteTable(
  'preference_profiles',
  {
    id: integer('id').primaryKey(),
    kind: text('kind').$type<ProfileKind>().notNull(),
    version: integer('version').notNull(),
    content: json<unknown>('content_json').notNull(),
    sourceRefs: json<unknown[]>('source_refs_json').notNull().default([]),
    snapshot: json<unknown[]>('snapshot_json').notNull().default([]),
    inputRevision: integer('input_revision').notNull(),
    model: text('model'),
    createdAt: text('created_at').notNull(),
    /**
     * User choice, not model output: indexes of the preference cards switched off in this version. Switched-off
     * cards stay visible but are not passed to the search.
     */
    disabled: json<number[]>('disabled_json').notNull().default([])
  },
  (t) => [
    unique('preference_profiles_kind_version').on(t.kind, t.version),
    check('preference_profiles_kind_check', oneOf('kind', PROFILE_KINDS))
  ]
)

/**
 * Stage 4: the user's interest areas (industries or product areas). Only areas the user added or explicitly picked
 * from suggestions are stored; an unpicked suggestion is never saved.
 */
export const industries = sqliteTable(
  'industries',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    /** interestAreaKey(name): one area per key. */
    normalizedName: text('normalized_name').notNull().unique(),
    /** "user" = Custom, "model" = Generated. */
    origin: text('origin').$type<'model' | 'user'>().notNull(),
    /** Generated areas: why the model suggested it (its basis); never rewritten by an edit. Empty for custom. */
    explanation: text('explanation').notNull().default(''),
    examples: json<string[]>('examples_json').notNull().default([]),
    /** Switched on: the search may use it. The column keeps its Stage 1 name. */
    active: integer('selected', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    description: text('description').notNull().default(''),
    /** Generated areas: the suggestion exactly as the model returned it (InterestAreaSuggestion). */
    suggestion: json<unknown>('suggestion_json'),
    /** When the user last changed name, description or examples. */
    editedAt: text('edited_at')
  },
  () => [
    check('industries_origin_check', oneOf('origin', ['model', 'user'])),
    check('industries_selected_check', oneOf('selected', [0, 1]))
  ]
)

export const searchDirections = sqliteTable(
  'search_directions',
  {
    id: integer('id').primaryKey(),
    runId: integer('run_id').references(() => searchRuns.id),
    seriesId: integer('series_id').references(() => researchSeries.id),
    mode: text('mode').$type<(typeof DIRECTION_MODES)[number]>().notNull(),
    useCompanyProfile: integer('use_company_profile', { mode: 'boolean' }).notNull(),
    companyProfileId: integer('company_profile_id').references(() => preferenceProfiles.id),
    useJobProfile: integer('use_job_profile', { mode: 'boolean' }).notNull(),
    jobProfileId: integer('job_profile_id').references(() => preferenceProfiles.id),
    useIndustries: integer('use_industries', { mode: 'boolean' }).notNull(),
    industries: json<string[]>('industries_json').notNull().default([]),
    customText: text('custom_text').notNull().default(''),
    brief: json<unknown>('brief_json'),
    plan: json<unknown>('plan_json'),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    index('search_directions_run').on(t.runId),
    index('search_directions_series').on(t.seriesId),
    check('search_directions_mode_check', oneOf('mode', DIRECTION_MODES)),
    check(
      'search_directions_flags_check',
      sql.raw('use_company_profile IN (0, 1) AND use_job_profile IN (0, 1) AND use_industries IN (0, 1)')
    )
  ]
)

export const researchSteps = sqliteTable(
  'research_steps',
  {
    id: integer('id').primaryKey(),
    runId: integer('run_id')
      .notNull()
      .references(() => searchRuns.id),
    seriesId: integer('series_id').references(() => researchSeries.id),
    directionId: integer('direction_id').references(() => searchDirections.id),
    stage: text('stage').$type<(typeof RESEARCH_STAGES)[number]>().notNull(),
    status: text('status').$type<(typeof STEP_STATUSES)[number]>().notNull(),
    queries: json<string[]>('queries_json').notNull().default([]),
    sources: json<unknown[]>('sources_json').notNull().default([]),
    entities: json<unknown[]>('entities_json').notNull().default([]),
    result: json<unknown>('result_json'),
    error: text('error'),
    exhausted: integer('exhausted', { mode: 'boolean' }).notNull().default(false),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at')
  },
  (t) => [
    index('research_steps_run').on(t.runId),
    check('research_steps_stage_check', oneOf('stage', RESEARCH_STAGES)),
    check('research_steps_status_check', oneOf('status', STEP_STATUSES)),
    check('research_steps_exhausted_check', oneOf('exhausted', [0, 1]))
  ]
)

export const jobAssessments = sqliteTable(
  'job_assessments',
  {
    id: integer('id').primaryKey(),
    jobId: integer('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    runId: integer('run_id').references(() => searchRuns.id),
    interest: text('interest').$type<(typeof ASSESSMENT_INTEREST)[number]>().notNull(),
    constraintsFit: text('constraints_fit').$type<(typeof ASSESSMENT_FIT)[number]>().notNull(),
    confirmation: text('confirmation').$type<(typeof ASSESSMENT_CONFIRMATION)[number]>().notNull(),
    reasons: json<string[]>('reasons_json').notNull().default([]),
    components: json<Record<string, unknown>>('components_json').notNull().default({}),
    version: text('version').notNull(),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    index('job_assessments_job').on(t.jobId),
    check('job_assessments_interest_check', oneOf('interest', ASSESSMENT_INTEREST)),
    check('job_assessments_fit_check', oneOf('constraints_fit', ASSESSMENT_FIT)),
    check('job_assessments_confirmation_check', oneOf('confirmation', ASSESSMENT_CONFIRMATION))
  ]
)
