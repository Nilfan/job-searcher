import { DatabaseSync } from 'node:sqlite'
import { and, asc, desc, eq, isNotNull, or, sql } from 'drizzle-orm'
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { appError } from '../../shared/errors'
import {
  COMPANY_LIST_STATUSES,
  CURRENCIES,
  type CompanyListEntry,
  type CompanyListStatus,
  type Preferences,
  type Resume,
  type SearchCriteria,
  type SeenJob
} from '../../shared/search/request'
import {
  COMPANY_ORIGINS,
  CompanyFacts,
  EMPTY_COMPANY_FACTS,
  JOB_VALIDITY,
  JobBrief,
  isCompanyRating,
  isJobRating,
  type CompanyOrigin,
  type JobValidity,
  type ProfileKind
} from '../../shared/search/records'
import { JobFinding, type RejectedCandidate } from '../../shared/search/result'
import {
  JOB_STATUSES,
  type CompanyRecord,
  type DroppedJob,
  type JobDateField,
  type JobRow,
  type JobStatus,
  type ProfileData,
  type RunJob,
  type RunSummary,
  type RunStatus,
  type RunTrigger,
  type SalaryFact,
  type Schedule,
  type ScheduleInput,
  type ScheduleResult
} from '../../shared/types'
import { briefFromFinding } from '../search/brief'
import { normalizeCriteria } from '../search/criteria'
import { DEFAULT_CRITERIA, DEFAULT_PREFERENCES } from '../search/defaults'
import { readRejected } from './legacy'
import { checkForeignKeys, runDrizzleMigrations, runLegacyMigrations } from './migrate'
import { companyKey, droppedKey, normalizeCompany, normalizeUrl, today } from './normalize'
import {
  companies,
  droppedJobs,
  feedbackRevisions,
  jobs,
  profile,
  runJobs,
  salaryFacts,
  schedules,
  searchRuns
} from './schema'

export { droppedKey, normalizeCompany, normalizeUrl, today } from './normalize'

/** Longest resume text kept (also the limit for extracted text). */
export const RESUME_MAX_CHARS = 60_000
/** Longest company name accepted when added by hand. */
export const COMPANY_NAME_MAX = 200

const DATE = /^\d{4}-\d{2}-\d{2}$/

type Db = NodeSQLiteDatabase
/** The database or an open transaction: helpers take either, so they can join the caller's transaction. */
type Executor = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * The app's database. Queries are built with Drizzle (src/main/db/schema.ts): typed, parameterized,
 * never assembled from model output. Several writes that belong together run in one transaction.
 */
export class AppDb {
  /** The raw SQLite connection, for PRAGMAs and tests. Application code uses `orm`. */
  readonly client: DatabaseSync
  readonly orm: Db

  /** `migrateTo` (tests only) stops at an older legacy schema version, to test later migrations on old data. */
  constructor(file: string, options: { migrateTo?: number } = {}) {
    this.client = new DatabaseSync(file)
    this.client.exec('PRAGMA journal_mode = WAL')
    this.orm = drizzle({ client: this.client })
    // Foreign keys are off while migrations rebuild tables, then checked once.
    this.client.exec('PRAGMA foreign_keys = OFF')
    runLegacyMigrations(this.client, options.migrateTo)
    if (options.migrateTo === undefined) runDrizzleMigrations(this.orm)
    checkForeignKeys(this.client)
    this.client.exec('PRAGMA foreign_keys = ON')
    if (options.migrateTo === undefined) this.seed()
  }

  close(): void {
    this.client.close()
  }

  /** Version of the frozen pre-Drizzle schema (8 once they all ran). */
  get schemaVersion(): number {
    return Number((this.client.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)
  }

  /** Names of the Drizzle migrations applied to this database. */
  appliedMigrations(): string[] {
    return (this.client.prepare(`SELECT name FROM __drizzle_migrations ORDER BY id`).all() as { name: string }[]).map(
      (r) => r.name
    )
  }

  /**
   * Creates the single profile row when it is missing. Companies are never seeded: the status list holds
   * only what the user (or an earlier version, kept by migration) put there, and a removed entry stays removed.
   */
  private seed(): void {
    const p = DEFAULT_PREFERENCES
    this.orm
      .insert(profile)
      .values({
        id: 1,
        countries: p.countries,
        minSalary: p.minSalary,
        currency: p.currency,
        wishes: p.wishes,
        criteria: DEFAULT_CRITERIA,
        updatedAt: new Date().toISOString()
      })
      .onConflictDoNothing()
      .run()
  }

  // ---- profile ----

  private profileRow() {
    return this.orm.select().from(profile).where(eq(profile.id, 1)).get()!
  }

  private updateProfile(values: Partial<typeof profile.$inferInsert>): void {
    this.orm
      .update(profile)
      .set({ ...values, updatedAt: new Date().toISOString() })
      .where(eq(profile.id, 1))
      .run()
  }

  getProfile(): ProfileData {
    const r = this.profileRow()
    return {
      resume: r.resumeText
        ? { fileName: r.resumeFileName, uploadedAt: r.resumeUploadedAt, editedAt: r.resumeEditedAt, text: r.resumeText }
        : null,
      preferences: {
        countries: Array.isArray(r.countries) ? r.countries : [],
        minSalary: r.minSalary,
        currency: CURRENCIES.find((c) => c === r.currency) ?? 'EUR',
        wishes: r.wishes
      },
      criteria: normalizeCriteria(r.criteria)
    }
  }

  /** The search rules as stored; a missing value means no rules, never a hidden default. */
  getCriteria(): SearchCriteria {
    return normalizeCriteria(this.profileRow().criteria)
  }

  saveCriteria(input: unknown): void {
    this.updateProfile({ criteria: normalizeCriteria(input) })
  }

  getResume(): Resume | null {
    const r = this.profileRow()
    return r.resumeText ? { fileName: r.resumeFileName, edited: r.resumeEditedAt !== null, text: r.resumeText } : null
  }

  /** Text extracted from an uploaded file; replaces any earlier (also edited) text. */
  setResume(fileName: string, text: string): void {
    this.updateProfile({
      resumeFileName: fileName,
      resumeText: text,
      resumeUploadedAt: new Date().toISOString(),
      resumeEditedAt: null
    })
  }

  /** The user's own version of the text; keeps the file name it came from, if any. */
  saveResumeText(text: string, now = new Date()): void {
    const clean = String(text ?? '')
      .replace(/\r\n?/g, '\n')
      .trim()
    if (!clean) throw appError('resumeEmpty')
    if (clean.length > RESUME_MAX_CHARS) throw appError('resumeTooLong', String(RESUME_MAX_CHARS))
    this.updateProfile({ resumeText: clean, resumeEditedAt: now.toISOString() })
  }

  clearResume(): void {
    this.updateProfile({ resumeFileName: null, resumeText: null, resumeUploadedAt: null, resumeEditedAt: null })
  }

  savePreferences(p: Preferences): void {
    const countries = [...new Set(p.countries.map((c) => c.trim()).filter(Boolean))]
    const minSalary =
      typeof p.minSalary === 'number' && Number.isFinite(p.minSalary) && p.minSalary > 0 ? p.minSalary : null
    if (!CURRENCIES.includes(p.currency)) throw appError('unknownCurrency')
    this.updateProfile({ countries, minSalary, currency: p.currency, wishes: String(p.wishes ?? '').slice(0, 20_000) })
  }

  // ---- feedback revisions ----

  /** Current revision of the inputs of a preference profile; changes on every relevant edit. */
  feedbackRevision(kind: ProfileKind): number {
    return this.orm.select().from(feedbackRevisions).where(eq(feedbackRevisions.kind, kind)).get()?.revision ?? 0
  }

  /**
   * Marks the inputs of a preference profile as changed. Called in the same transaction as the change:
   * a rating or note, or a significant fact (company facts, job title or brief) of a rated or noted record.
   * Application status, validity and list status are not preference inputs and never bump it.
   * Deleting a rated or noted record (not possible yet) must bump it too.
   */
  private bumpRevision(q: Executor, kind: ProfileKind): void {
    q.update(feedbackRevisions)
      .set({ revision: sql`${feedbackRevisions.revision} + 1` })
      .where(eq(feedbackRevisions.kind, kind))
      .run()
  }

  // ---- companies ----

  /** The status list (blacklist, known, needs clarification) that goes into the search prompt. */
  listCompanies(): CompanyListEntry[] {
    return this.orm
      .select({ name: companies.name, status: companies.status, reason: companies.reason })
      .from(companies)
      .where(isNotNull(companies.status))
      .orderBy(asc(companies.name))
      .all()
      .map((r) => ({ name: r.name, status: r.status!, reason: r.reason }))
  }

  /** List status of a company by normalized name; null if it has none. Similar names are never merged. */
  companyStatus(name: string): CompanyListStatus | null {
    return (
      this.orm
        .select({ status: companies.status })
        .from(companies)
        .where(eq(companies.normalizedName, companyKey(name)))
        .get()?.status ?? null
    )
  }

  /**
   * Id of the company with exactly this normalized name, created if missing. Matching is exact on the
   * normalized name only (legal suffixes and punctuation ignored): "Peec AI" and "Peak AI" stay two companies.
   */
  companyIdFor(
    name: string,
    origin: CompanyOrigin,
    isDemo = false,
    now = new Date().toISOString(),
    q: Executor = this.orm
  ): number {
    const key = companyKey(name)
    const found = q.select({ id: companies.id }).from(companies).where(eq(companies.normalizedName, key)).get()
    if (found) return found.id
    return Number(
      q
        .insert(companies)
        .values({ name: name.trim(), normalizedName: key, origin, isDemo, createdAt: now, updatedAt: now })
        .run().lastInsertRowid
    )
  }

  /** Puts a company on the status list (or takes it off with null). Rating and note are not touched. */
  setCompanyListStatus(name: string, status: CompanyListStatus | null, reason = ''): number {
    const id = this.companyIdFor(name, 'user')
    this.setCompanyListStatusById(id, status, reason)
    return id
  }

  /** Status-list entry of a company by id (null = off the list, reason cleared). */
  setCompanyListStatusById(id: number, status: CompanyListStatus | null, reason: string, now = new Date()): void {
    if (status !== null && !COMPANY_LIST_STATUSES.includes(status)) throw appError('unknownStatus')
    this.updateCompany(id, {
      status,
      reason: status
        ? String(reason ?? '')
            .trim()
            .slice(0, 500)
        : '',
      updatedAt: now.toISOString()
    })
  }

  private companySelection() {
    return {
      company: companies,
      jobCount: sql<number>`(SELECT COUNT(*) FROM ${jobs} WHERE ${jobs.companyId} = ${companies.id})`
    }
  }

  getCompany(id: number): CompanyRecord | null {
    const r = this.orm.select(this.companySelection()).from(companies).where(eq(companies.id, id)).get()
    return r ? toCompanyRecord(r.company, r.jobCount) : null
  }

  listCompanyRecords(): CompanyRecord[] {
    return this.orm
      .select(this.companySelection())
      .from(companies)
      .orderBy(sql`${companies.name} COLLATE NOCASE`)
      .all()
      .map((r) => toCompanyRecord(r.company, r.jobCount))
  }

  /**
   * Adds a company by name only (website and facts stay unknown; nothing is looked up).
   * A name that normalizes to an existing company is refused, so "Acme" and "Acme GmbH" do not become two cards.
   */
  addCompany(name: string, now = new Date()): number {
    const clean = String(name ?? '')
      .trim()
      .replace(/\s+/g, ' ')
    if (!clean) throw appError('companyNameEmpty')
    if (clean.length > COMPANY_NAME_MAX) throw appError('companyNameTooLong', String(COMPANY_NAME_MAX))
    const existing = this.orm
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.normalizedName, companyKey(clean)))
      .get()
    if (existing) throw appError('companyExists', existing.name)
    return this.companyIdFor(clean, 'user', false, now.toISOString())
  }

  /** 1–4 stars or null to clear. Does not change the list status: a low rating is not a blacklist. */
  setCompanyRating(id: number, rating: number | null, now = new Date()): void {
    if (rating !== null && !isCompanyRating(rating)) throw appError('badRating')
    this.setCompanyFeedback(id, { rating }, now)
  }

  setCompanyNote(id: number, note: string | null, now = new Date()): void {
    this.setCompanyFeedback(id, { note: cleanNote(note) }, now)
  }

  private setCompanyFeedback(id: number, change: { rating?: number | null; note?: string | null }, now: Date): void {
    this.orm.transaction((tx) => {
      const before = tx
        .select({ rating: companies.rating, note: companies.note })
        .from(companies)
        .where(eq(companies.id, id))
        .get()
      if (!before) throw appError('notFound')
      const t = now.toISOString()
      tx.update(companies)
        .set({ ...change, feedbackUpdatedAt: t, updatedAt: t })
        .where(eq(companies.id, id))
        .run()
      const changed =
        ('rating' in change && change.rating !== before.rating) || ('note' in change && change.note !== before.note)
      if (changed) this.bumpRevision(tx, 'company')
    })
  }

  /**
   * Facts about a company found by research (Stage 7 fills these). The company profile's inputs change only
   * when the company is rated or has a note.
   */
  setCompanyFacts(
    id: number,
    facts: {
      website?: string | null
      product?: string | null
      industry?: string | null
      productType?: string | null
      facts?: CompanyFacts
    },
    now = new Date()
  ): void {
    this.orm.transaction((tx) => {
      const before = tx.select().from(companies).where(eq(companies.id, id)).get()
      if (!before) throw appError('notFound')
      const t = now.toISOString()
      tx.update(companies)
        .set({ ...facts, factsUpdatedAt: t, updatedAt: t })
        .where(eq(companies.id, id))
        .run()
      const significant =
        (['website', 'product', 'industry', 'productType'] as const).some(
          (k) => k in facts && facts[k] !== before[k]
        ) ||
        ('facts' in facts && JSON.stringify(facts.facts) !== JSON.stringify(before.facts))
      if (significant && (before.rating !== null || before.note !== null)) this.bumpRevision(tx, 'company')
    })
  }

  private updateCompany(id: number, values: Partial<typeof companies.$inferInsert>): void {
    const r = this.orm.update(companies).set(values).where(eq(companies.id, id)).run()
    if (Number(r.changes) === 0) throw appError('notFound')
  }

  // ---- runs ----

  startRun(
    adapter: 'codex' | 'fake',
    model: string | null,
    trigger: RunTrigger = 'manual',
    now = new Date(),
    prompt: string | null = null
  ): number {
    return Number(
      this.orm
        .insert(searchRuns)
        .values({ status: 'running', adapter, model, trigger, startedAt: now.toISOString(), prompt })
        .run().lastInsertRowid
    )
  }

  finishRun(
    id: number,
    result: {
      status: Exclude<RunStatus, 'running'>
      error?: string | null
      notes?: string | null
      queries?: string[]
      rejected?: RejectedCandidate[]
      rawOutput?: string | null
    },
    now = new Date()
  ): void {
    this.orm
      .update(searchRuns)
      .set({
        status: result.status,
        finishedAt: now.toISOString(),
        error: result.error ?? null,
        notes: result.notes ?? null,
        queries: result.queries ?? [],
        rejected: result.rejected ?? [],
        rawOutput: result.rawOutput ?? null
      })
      .where(eq(searchRuns.id, id))
      .run()
  }

  /** Runs left "running" by a crash or a closed app. */
  markInterruptedRuns(): number {
    return Number(
      this.orm
        .update(searchRuns)
        .set({ status: 'interrupted', finishedAt: new Date().toISOString() })
        .where(eq(searchRuns.status, 'running'))
        .run().changes
    )
  }

  getRun(id: number): RunSummary | null {
    const r = this.orm.select().from(searchRuns).where(eq(searchRuns.id, id)).get()
    if (!r) return null
    const runJobRows = this.orm
      .select({ job: jobs, change: runJobs.change })
      .from(runJobs)
      .innerJoin(jobs, eq(jobs.id, runJobs.jobId))
      .where(eq(runJobs.runId, id))
      .orderBy(asc(jobs.id))
      .all()
    return {
      id: r.id,
      status: r.status,
      trigger: r.trigger === 'schedule' ? 'schedule' : 'manual',
      adapter: r.adapter === 'fake' ? 'fake' : 'codex',
      model: r.model,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      error: r.error,
      notes: r.notes,
      queries: Array.isArray(r.queries) ? r.queries : [],
      prompt: r.prompt,
      jobs: runJobRows.map((x): RunJob => ({ ...toJobRow(x.job), change: x.change === 'seen' ? 'seen' : 'new' })),
      rejected: (Array.isArray(r.rejected) ? r.rejected : []).flatMap(readRejected)
    }
  }

  lastRun(): RunSummary | null {
    const r = this.orm.select({ id: searchRuns.id }).from(searchRuns).orderBy(desc(searchRuns.id)).limit(1).get()
    return r ? this.getRun(r.id) : null
  }

  /** Id of the most recent run, or null; lets a previewed prompt detect that another run happened since. */
  lastRunId(): number | null {
    return (
      this.orm
        .select({ id: sql<number | null>`MAX(${searchRuns.id})` })
        .from(searchRuns)
        .get()?.id ?? null
    )
  }

  /** Start time of the most recent search of any outcome, for the scheduler's 2-hour rule. */
  lastRunStartedAt(): Date | null {
    const r = this.orm
      .select({ startedAt: searchRuns.startedAt })
      .from(searchRuns)
      .orderBy(desc(searchRuns.startedAt))
      .limit(1)
      .get()
    return r ? new Date(r.startedAt) : null
  }

  // ---- dropped jobs ----

  /**
   * Keeps candidates a run dropped. "already_seen" is skipped: it is a duplicate, not an unsuitable job.
   * The same job dropped again updates its row (reason, dates, counter). `findings` holds full data
   * for jobs the app itself dropped (company on the list), keyed by droppedKey.
   */
  recordDropped(
    runId: number,
    candidates: RejectedCandidate[],
    now = new Date(),
    findings = new Map<string, JobFinding>()
  ): void {
    const t = now.toISOString()
    this.orm.transaction((tx) => {
      for (const c of candidates) {
        if (c.reason === 'already_seen') continue
        const key = droppedKey(c)
        tx.insert(droppedJobs)
          .values({
            key,
            company: c.company,
            title: c.title,
            url: c.url,
            reason: c.reason,
            details: c.details,
            summary: c.summary,
            locations: c.locations,
            techStack: c.techStack,
            finding: findings.get(key) ?? null,
            firstSeenAt: t,
            lastSeenAt: t,
            lastRunId: runId
          })
          .onConflictDoUpdate({
            target: droppedJobs.key,
            set: {
              company: sql`excluded.company`,
              title: sql`excluded.title`,
              url: sql`excluded.url`,
              reason: sql`excluded.reason`,
              details: sql`excluded.details`,
              summary: sql`excluded.summary`,
              locations: sql`excluded.locations_json`,
              techStack: sql`excluded.tech_stack_json`,
              finding: sql`COALESCE(excluded.finding_json, ${droppedJobs.finding})`,
              lastSeenAt: sql`excluded.last_seen_at`,
              lastRunId: sql`excluded.last_run_id`,
              timesSeen: sql`${droppedJobs.timesSeen} + 1`
            }
          })
          .run()
      }
    })
  }

  listDropped(): DroppedJob[] {
    return this.orm
      .select()
      .from(droppedJobs)
      .orderBy(desc(droppedJobs.lastSeenAt), desc(droppedJobs.id))
      .all()
      .map((r) => ({
        id: r.id,
        company: r.company,
        title: r.title,
        url: r.url,
        reason: r.reason as DroppedJob['reason'],
        details: r.details,
        summary: r.summary,
        locations: Array.isArray(r.locations) ? r.locations : [],
        techStack: Array.isArray(r.techStack) ? r.techStack : [],
        firstSeenAt: r.firstSeenAt,
        lastSeenAt: r.lastSeenAt,
        timesSeen: r.timesSeen,
        restoredJobId: r.restoredJobId,
        restoredAt: r.restoredAt
      }))
  }

  /** The full finding stored with a dropped job (only when the app itself dropped a complete job). */
  droppedFinding(id: number): JobFinding | null {
    const r = this.orm.select({ finding: droppedJobs.finding }).from(droppedJobs).where(eq(droppedJobs.id, id)).get()
    if (!r) throw appError('notFound')
    const parsed = JobFinding.safeParse(r.finding)
    return parsed.success ? parsed.data : null
  }

  markDroppedRestored(id: number, jobId: number, now = new Date()): void {
    this.orm
      .update(droppedJobs)
      .set({ restoredJobId: jobId, restoredAt: now.toISOString() })
      .where(eq(droppedJobs.id, id))
      .run()
  }

  // ---- schedules ----

  /** Raw schedules without the computed next run (see ScheduleService). */
  listSchedules(): (Omit<Schedule, 'nextRunAt'> & { lastHandledAt: string })[] {
    return this.orm
      .select()
      .from(schedules)
      .orderBy(asc(schedules.id))
      .all()
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        dates: Array.isArray(r.dates) ? r.dates : [],
        weekdays: Array.isArray(r.weekdays) ? r.weekdays : [],
        time: r.time,
        anchorDate: r.anchorDate,
        runIfRecent: r.runIfRecent,
        enabled: r.enabled,
        createdAt: r.createdAt,
        lastHandledAt: r.lastHandledAt,
        lastResult: r.lastResult as ScheduleResult | null,
        lastResultAt: r.lastResultAt,
        lastRunId: r.lastRunId
      }))
  }

  private scheduleValues(input: ScheduleInput) {
    return {
      kind: input.kind,
      dates: input.dates,
      weekdays: input.weekdays,
      time: input.time,
      anchorDate: input.anchorDate,
      enabled: input.enabled,
      runIfRecent: input.runIfRecent
    }
  }

  /** `input` must be validated. last_handled_at = now, so past launch times never fire right after creation. */
  createSchedule(input: ScheduleInput, now = new Date()): number {
    const t = now.toISOString()
    return Number(
      this.orm
        .insert(schedules)
        .values({ ...this.scheduleValues(input), createdAt: t, updatedAt: t, lastHandledAt: t })
        .run().lastInsertRowid
    )
  }

  /** Editing also resets last_handled_at, so the new rule starts from now. */
  updateSchedule(id: number, input: ScheduleInput, now = new Date()): void {
    const t = now.toISOString()
    const r = this.orm
      .update(schedules)
      .set({ ...this.scheduleValues(input), updatedAt: t, lastHandledAt: t })
      .where(eq(schedules.id, id))
      .run()
    if (Number(r.changes) === 0) throw appError('notFound')
  }

  deleteSchedule(id: number): void {
    this.orm.delete(schedules).where(eq(schedules.id, id)).run()
  }

  markScheduleHandled(
    id: number,
    occurrence: Date,
    result: ScheduleResult,
    runId: number | null,
    now = new Date()
  ): void {
    this.orm
      .update(schedules)
      .set({
        lastHandledAt: occurrence.toISOString(),
        lastResult: result,
        lastResultAt: now.toISOString(),
        lastRunId: sql`COALESCE(${runId}, ${schedules.lastRunId})`
      })
      .where(eq(schedules.id, id))
      .run()
  }

  // ---- jobs ----

  /**
   * Stores a validated finding. Same ATS ID or same normalized URL = the same job: model-side fields are
   * refreshed, user fields (rating, note, status, dates, company link) are kept. One transaction.
   */
  upsertJob(
    runId: number | null,
    finding: JobFinding,
    isDemo: boolean,
    addedManually = false
  ): { jobId: number; change: 'new' | 'seen' } {
    const now = new Date().toISOString()
    const normalized = normalizeUrl(finding.url)
    return this.orm.transaction((tx) => {
      const sameUrl = eq(jobs.normalizedUrl, normalized)
      const existing = tx
        .select()
        .from(jobs)
        .where(
          finding.atsJobId
            ? or(and(eq(jobs.atsProvider, finding.atsProvider), eq(jobs.atsJobId, finding.atsJobId)), sameUrl)
            : sameUrl
        )
        .get()

      const modelFields = {
        company: finding.company,
        title: finding.title,
        url: finding.url,
        techStack: finding.techStack,
        finding,
        lastSeenAt: now
      }
      let jobId: number
      if (existing) {
        jobId = existing.id
        tx.update(jobs)
          // A job found again by a search is verified again, so it is no longer "added manually".
          .set(addedManually ? modelFields : { ...modelFields, addedManually: false })
          .where(eq(jobs.id, jobId))
          .run()
      } else {
        jobId = Number(
          tx
            .insert(jobs)
            .values({
              ...modelFields,
              normalizedUrl: normalized,
              atsProvider: finding.atsProvider,
              atsJobId: finding.atsJobId,
              isDemo,
              addedManually,
              firstSeenAt: now
            })
            .run().lastInsertRowid
        )
      }

      const companyId = existing?.companyId ?? this.companyIdFor(finding.company, 'search', isDemo, now, tx)
      const brief = briefFromFinding(finding, now)
      this.applyFinding(tx, jobId, companyId, finding, brief, now)

      const hasFeedback = existing !== undefined && (existing.rating !== null || existing.note !== null)
      const significant =
        existing !== undefined &&
        (existing.title !== finding.title || JSON.stringify(existing.brief) !== JSON.stringify(brief))
      if (hasFeedback && significant) this.bumpRevision(tx, 'job')

      const change = existing ? 'seen' : 'new'
      if (runId !== null)
        tx.insert(runJobs)
          .values({ runId, jobId, change })
          .onConflictDoUpdate({ target: [runJobs.runId, runJobs.jobId], set: { change } })
          .run()
      return { jobId, change }
    })
  }

  /** Model-side data of a job from a finding: brief, validity, salary facts, company link. */
  private applyFinding(
    tx: Executor,
    jobId: number,
    companyId: number,
    finding: JobFinding,
    brief: JobBrief,
    at: string
  ): void {
    const validity: JobValidity =
      finding.liveness.status === 'open_confirmed'
        ? 'open'
        : finding.liveness.status === 'closed'
          ? 'closed'
          : 'unconfirmed'
    tx.update(jobs)
      .set({
        companyId,
        brief,
        briefUpdatedAt: at,
        validity,
        validityReason: finding.liveness.reason,
        validityCheckedAt: at
      })
      .where(eq(jobs.id, jobId))
      .run()
    tx.delete(salaryFacts)
      .where(and(eq(salaryFacts.jobId, jobId), eq(salaryFacts.origin, 'finding')))
      .run()
    if (finding.salaries.length)
      tx.insert(salaryFacts)
        .values(
          finding.salaries.map((s) => ({
            jobId,
            kind: s.sourceKind,
            component: s.component,
            min: s.min,
            max: s.max,
            currency: s.currency,
            period: s.period,
            country: s.country,
            sources: [{ url: s.sourceUrl, checkedAt: s.checkedAt }],
            quote: s.quote,
            checkedAt: s.checkedAt,
            origin: 'finding' as const,
            createdAt: at
          }))
        )
        .run()
  }

  jobSalaries(jobId: number): SalaryFact[] {
    return this.orm
      .select()
      .from(salaryFacts)
      .where(eq(salaryFacts.jobId, jobId))
      .orderBy(asc(salaryFacts.id))
      .all()
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        component: r.component,
        min: r.min,
        max: r.max,
        currency: r.currency,
        period: r.period,
        country: r.country,
        level: r.level,
        sources: Array.isArray(r.sources) ? r.sources : [],
        quote: r.quote,
        checkedAt: r.checkedAt,
        confidence: r.confidence,
        origin: r.origin === 'research' ? 'research' : 'finding'
      }))
  }

  /** 1–5 stars or null to clear. Independent of validity, application status and the company's rating. */
  setJobRating(id: number, rating: number | null, now = new Date()): void {
    if (rating !== null && !isJobRating(rating)) throw appError('badRating')
    this.setJobFeedback(id, { rating }, now)
  }

  setJobNote(id: number, note: string | null, now = new Date()): void {
    this.setJobFeedback(id, { note: cleanNote(note) }, now)
  }

  private setJobFeedback(id: number, change: { rating?: number | null; note?: string | null }, now: Date): void {
    this.orm.transaction((tx) => {
      const before = tx.select({ rating: jobs.rating, note: jobs.note }).from(jobs).where(eq(jobs.id, id)).get()
      if (!before) throw appError('notFound')
      tx.update(jobs)
        .set({ ...change, feedbackUpdatedAt: now.toISOString() })
        .where(eq(jobs.id, id))
        .run()
      const changed =
        ('rating' in change && change.rating !== before.rating) || ('note' in change && change.note !== before.note)
      if (changed) this.bumpRevision(tx, 'job')
    })
  }

  setJobValidity(id: number, validity: JobValidity, reason: string | null, now = new Date()): void {
    if (!JOB_VALIDITY.includes(validity)) throw appError('badValidity')
    const r = this.orm
      .update(jobs)
      .set({ validity, validityReason: reason, validityCheckedAt: now.toISOString() })
      .where(eq(jobs.id, id))
      .run()
    if (Number(r.changes) === 0) throw appError('notFound')
  }

  listJobs(): JobRow[] {
    return this.orm.select().from(jobs).orderBy(desc(jobs.lastSeenAt), desc(jobs.id)).all().map(toJobRow)
  }

  seenJobs(): SeenJob[] {
    return this.orm
      .select({ company: jobs.company, title: jobs.title, url: jobs.url, atsJobId: jobs.atsJobId })
      .from(jobs)
      .orderBy(asc(jobs.id))
      .all()
  }

  /**
   * Sets the user's status. "applied" fills applied_at and "rejected" fills rejected_at with today,
   * only if empty: an earlier date (or one the user typed) is never overwritten. Dates stay when the status changes.
   */
  setJobStatus(id: number, status: JobStatus | null, day = today()): void {
    if (status !== null && !JOB_STATUSES.includes(status)) throw appError('unknownStatus')
    this.orm
      .update(jobs)
      .set({
        userStatus: status,
        appliedAt: status === 'applied' ? sql`COALESCE(${jobs.appliedAt}, ${day})` : undefined,
        rejectedAt: status === 'rejected' ? sql`COALESCE(${jobs.rejectedAt}, ${day})` : undefined
      })
      .where(eq(jobs.id, id))
      .run()
  }

  /** Manual edit of a date; null clears it. */
  setJobDate(id: number, field: JobDateField, date: string | null): void {
    if (date !== null && (!DATE.test(date) || Number.isNaN(Date.parse(date)))) throw appError('badDate')
    if (field !== 'appliedAt' && field !== 'rejectedAt') throw appError('badDate')
    this.orm
      .update(jobs)
      .set({ [field]: date })
      .where(eq(jobs.id, id))
      .run()
  }
}

/** A JSON column validated with its schema; null when missing or invalid. */
function parseWith<T>(
  schema: { safeParse(x: unknown): { success: true; data: T } | { success: false } },
  value: unknown
): T | null {
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function toJobRow(r: typeof jobs.$inferSelect): JobRow {
  return {
    id: r.id,
    company: r.company,
    title: r.title,
    url: r.url,
    techStack: Array.isArray(r.techStack) ? r.techStack : [],
    status: JOB_STATUSES.find((s) => s === r.userStatus) ?? null,
    appliedAt: r.appliedAt,
    rejectedAt: r.rejectedAt,
    addedManually: r.addedManually,
    isDemo: r.isDemo,
    firstSeenAt: r.firstSeenAt,
    lastSeenAt: r.lastSeenAt,
    finding: JobFinding.parse(r.finding),
    companyId: r.companyId,
    rating: isJobRating(r.rating) ? r.rating : null,
    note: r.note,
    validity: JOB_VALIDITY.find((v) => v === r.validity) ?? 'unchecked',
    validityReason: r.validityReason,
    brief: parseWith(JobBrief, r.brief)
  }
}

function toCompanyRecord(r: typeof companies.$inferSelect, jobCount: number): CompanyRecord {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    reason: r.reason,
    website: r.website,
    product: r.product,
    industry: r.industry,
    productType: r.productType,
    facts: parseWith(CompanyFacts, r.facts) ?? EMPTY_COMPANY_FACTS,
    factsUpdatedAt: r.factsUpdatedAt,
    note: r.note,
    rating: isCompanyRating(r.rating) ? r.rating : null,
    origin: COMPANY_ORIGINS.find((o) => o === r.origin) ?? 'legacy_list',
    isDemo: r.isDemo,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    jobCount: Number(jobCount)
  }
}

/** Trimmed note; empty = no note. */
function cleanNote(note: string | null): string | null {
  const text = typeof note === 'string' ? note.trim().slice(0, 5000) : ''
  return text || null
}
