import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { and, asc, count, desc, eq, inArray, isNotNull, max, ne, or, sql } from 'drizzle-orm'
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { appError } from '../../shared/errors'
import type { DataSummary } from '../../shared/data'
import type { JobImportOrigin } from '../../shared/search/job-import-constants'
import { normalizeGeography } from '../../shared/search/countries'
import {
  COMPANY_LIST_STATUSES,
  isCurrency,
  type Currency,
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
  LastFill,
  isCompanyRating,
  isJobRating,
  type CompanyOrigin,
  type JobValidity,
  type ProfileKind
} from '../../shared/search/records'
import {
  BASIC_FIELDS,
  DESCRIPTION_MAX,
  missingBasicFields,
  needsClarification,
  stackKey,
  type BasicField,
  type BasicValues,
  type CompanyInfoAnswer,
  type FillOutcome,
  type FillSnapshot,
  type SourcedField
} from '../../shared/search/company-info'
import {
  MAX_CUSTOM_PREFERENCE_LENGTH,
  MAX_PREFERENCES,
  MAX_PROFILE_RECORDS,
  PREFERENCE_DIRECTIONS,
  StoredProfileContent,
  hasCards,
  preferenceItems,
  preferenceTitleKey,
  type CustomPreference,
  type PreferenceCards,
  type PreferenceDirection,
  type PreferenceItem,
  type CompanyInput,
  type JobInput
} from '../../shared/search/preferences'
import {
  MAX_AREA_DESCRIPTION_LENGTH,
  MAX_AREA_EXAMPLE_LENGTH,
  MAX_AREA_EXAMPLES,
  MAX_AREA_NAME_LENGTH,
  interestAreaKey,
  type InterestArea,
  type InterestAreaInput,
  type InterestAreaSuggestion
} from '../../shared/search/interest-areas'
import {
  JobFinding,
  StoredJobFinding,
  upgradeRejectedReason,
  type BatchDirection,
  type RejectedCandidate,
  type SearchResult
} from '../../shared/search/result'
import {
  StoredSalaryBasisNote,
  StoredSalaryResearch,
  type SalaryAmount,
  type SalaryKind,
  type SalaryOutcome,
  type SalaryResearch,
  type SalaryResearchAnswer
} from '../../shared/search/salary'
import {
  JOB_STATUSES,
  type CompanyRecord,
  type CompanyWatch,
  type DroppedJob,
  type JobDateField,
  type JobRow,
  type JobStatus,
  type PreferenceProfile,
  type ProfileChanges,
  type ProfileData,
  RESUME_MAX_CHARS,
  RESUME_SUMMARY_MAX_CHARS,
  WISHES_MAX_CHARS,
  type JobUpdate,
  type RunBatch,
  type RunJob,
  type RunLaunch,
  type RunPlan,
  type RunSummary,
  type RunStatus,
  type RunTrigger,
  type SalaryFact,
  type Schedule,
  type ScheduleInput,
  type ScheduleResult,
  type StopReason,
  STOP_REASONS
} from '../../shared/types'
import { briefFromFinding } from '../search/brief'
import { findingValidity, WEAK_VALIDITY } from '../search/validity'
import {
  ASSESSMENT_VERSION,
  type ConstraintNote,
  type JobAssessment,
  type PreferenceEffect
} from '../../shared/search/assessment'
import { jobUpdates } from '../search/updates'
import { cleanTexts, normalizeCriteria } from '../search/criteria'
import { DEFAULT_CRITERIA, DEFAULT_PREFERENCES } from '../search/defaults'
import { readRejected } from './legacy'
import { checkForeignKeys, runDrizzleMigrations, runLegacyMigrations } from './migrate'
import {
  directionText,
  runBlacklist,
  sentResumeText,
  usedAreas,
  usedPreferences,
  type LaunchChange,
  HISTORY_DIRECTIONS,
  HISTORY_EMPLOYERS,
  HISTORY_QUERIES,
  type LaunchHistoryItem,
  type LaunchParams
} from '../../shared/search/launch'
import { companyKey, droppedKey, normalizeCompany, normalizeUrl, today } from './normalize'
import {
  companies,
  customPreferences,
  dismissedPreferences,
  droppedJobs,
  feedbackRevisions,
  jobs,
  preferenceProfiles,
  profile,
  runJobs,
  salaryFacts,
  industries,
  jobAssessments,
  researchSeries,
  researchSteps,
  schedules,
  searchDirections,
  searchRuns
} from './schema'

export { companyKey, droppedKey, normalizeCompany, normalizeUrl, today } from './normalize'

export { RESUME_MAX_CHARS, WISHES_MAX_CHARS }

/** Plan 9.1: which version of the resume text a summary belongs to. Line endings and outer spaces do not count. */
export function resumeVersion(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n?/g, '\n').trim()).digest('hex').slice(0, 16)
}

/** Plan 9.1: every summary column, empty (no summary). */
const NO_SUMMARY = {
  resumeSummaryText: null,
  resumeSummarySource: null,
  resumeSummaryCreatedAt: null,
  resumeSummaryEditedAt: null,
  resumeSummaryModel: null,
  resumeSummaryEffort: null
} as const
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
      // Plan 9.1: outdated when the resume text is no longer the one the summary was made from or checked against.
      resumeSummary: r.resumeSummaryText
        ? {
            text: r.resumeSummaryText,
            createdAt: r.resumeSummaryCreatedAt,
            editedAt: r.resumeSummaryEditedAt,
            model: r.resumeSummaryModel,
            effort: r.resumeSummaryEffort,
            stale: r.resumeSummarySource !== resumeVersion(r.resumeText ?? '')
          }
        : null,
      preferences: {
        // Codes; names saved before the country picker are converted when clear, kept otherwise (plan 7.5).
        countries: normalizeGeography(r.countries),
        minSalary: r.minSalary,
        // Plan 7.16: a stored code outside the list is kept as is, never silently replaced by EUR/USD. The form marks
        // it as unsupported and saving or launching asks for a supported one (errors.unknownCurrency).
        currency: r.currency as Currency,
        wishes: r.wishes
      },
      criteria: normalizeCriteria(r.criteria),
      retiredDomains: cleanTexts(r.retiredDomains),
      domainsToOffer: this.domainsToOffer(r.domainsToOffer)
    }
  }

  /** Plan 7.10: retired domains still to offer; one that is already an interest area is not offered again. */
  private domainsToOffer(stored: unknown): string[] {
    const areas = new Set(
      this.orm
        .select({ key: industries.normalizedName })
        .from(industries)
        .all()
        .map((a) => a.key)
    )
    return cleanTexts(stored).filter((d) => !areas.has(interestAreaKey(retiredAreaName(d))))
  }

  /**
   * Plan 7.10: adds one retired "interesting product domain" as an interest area (switched on), at the user's
   * request, and stops offering it. Already an area: nothing is added (no duplicate), the offer just goes.
   */
  adoptRetiredDomain(domain: string, now = new Date()): void {
    const r = this.profileRow()
    const offered = cleanTexts(r.domainsToOffer)
    const match = offered.find((d) => d.toLowerCase() === String(domain).trim().toLowerCase())
    if (!match) throw appError('notFound')
    const name = retiredAreaName(match)
    const exists = this.orm
      .select({ id: industries.id })
      .from(industries)
      .where(eq(industries.normalizedName, interestAreaKey(name)))
      .get()
    if (!exists) this.addInterestArea({ name, description: '', examples: [] }, null, now)
    this.updateProfile({ domainsToOffer: offered.filter((d) => d !== match) })
  }

  /** Plan 7.10: stops offering retired domains (all, or the given ones). They stay in the history. */
  dismissRetiredDomains(domains?: string[]): void {
    const drop = domains ? new Set(domains.map((d) => String(d).trim().toLowerCase())) : null
    const offered = cleanTexts(this.profileRow().domainsToOffer)
    this.updateProfile({ domainsToOffer: drop ? offered.filter((d) => !drop.has(d.toLowerCase())) : [] })
  }

  /** The search rules as stored; a missing value means no rules, never a hidden default. */
  getCriteria(): SearchCriteria {
    return normalizeCriteria(this.profileRow().criteria)
  }

  saveCriteria(input: unknown): void {
    this.saveProfile({ criteria: input as SearchCriteria })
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
    this.saveProfile({ resumeText: text }, now)
  }

  /** The resume and its summary (plan 9.1: the summary is made from the resume and goes with it). */
  clearResume(): void {
    this.updateProfile({
      resumeFileName: null,
      resumeText: null,
      resumeUploadedAt: null,
      resumeEditedAt: null,
      ...NO_SUMMARY
    })
  }

  /**
   * Plan 9.1: a summary the model made from the resume text `source`, in place of the earlier one (edits included).
   * Linked to that text: when the resume changed meanwhile, the summary is outdated at once.
   */
  setResumeSummary(
    summary: { text: string; source: string; model: string | null; effort: string | null },
    now = new Date()
  ): void {
    const text = summary.text.replace(/\r\n?/g, '\n').trim()
    if (!text) throw appError('summaryEmpty')
    if (text.length > RESUME_SUMMARY_MAX_CHARS) throw appError('summaryTooLong', String(RESUME_SUMMARY_MAX_CHARS))
    this.updateProfile({
      resumeSummaryText: text,
      resumeSummarySource: resumeVersion(summary.source),
      resumeSummaryCreatedAt: now.toISOString(),
      resumeSummaryEditedAt: null,
      resumeSummaryModel: summary.model,
      resumeSummaryEffort: summary.effort
    })
  }

  /** Plan 9.1: the user checked the outdated summary against the current resume and keeps it: no longer outdated. */
  markSummaryCurrent(): void {
    const r = this.profileRow()
    if (!r.resumeSummaryText) throw appError('notFound')
    if (!r.resumeText) throw appError('summaryNeedsResume')
    this.updateProfile({ resumeSummarySource: resumeVersion(r.resumeText) })
  }

  savePreferences(p: Preferences): void {
    this.saveProfile({ preferences: p })
  }

  /**
   * Saves the changed parts of About me together (plan 7.6): every part is checked first, then all of them are
   * written in one update, so a refused part leaves the others unsaved too. Parts left out stay as they are; the
   * resume text counts as edited only when it is passed.
   */
  saveProfile(changes: ProfileChanges, now = new Date()): void {
    const values: Partial<typeof profile.$inferInsert> = {}
    if (changes.resumeText !== undefined) {
      const clean = String(changes.resumeText ?? '')
        .replace(/\r\n?/g, '\n')
        .trim()
      if (!clean) throw appError('resumeEmpty')
      if (clean.length > RESUME_MAX_CHARS) throw appError('resumeTooLong', String(RESUME_MAX_CHARS))
      Object.assign(values, { resumeText: clean, resumeEditedAt: now.toISOString() })
    }
    if (changes.resumeSummary !== undefined) {
      // Plan 9.1: the user's own text of the summary; '' removes it. Editing it keeps its link to the resume version
      // it was made from, so a changed resume still marks it outdated. A summary written without one is linked to
      // the resume saved with it.
      const clean = String(changes.resumeSummary ?? '')
        .replace(/\r\n?/g, '\n')
        .trim()
      if (clean.length > RESUME_SUMMARY_MAX_CHARS) throw appError('summaryTooLong', String(RESUME_SUMMARY_MAX_CHARS))
      if (!clean) Object.assign(values, NO_SUMMARY)
      else {
        const r = this.profileRow()
        const resume = values.resumeText ?? r.resumeText
        if (!resume) throw appError('summaryNeedsResume')
        Object.assign(values, {
          resumeSummaryText: clean,
          resumeSummaryEditedAt: now.toISOString(),
          resumeSummarySource: r.resumeSummaryText ? r.resumeSummarySource : resumeVersion(resume)
        })
      }
    }
    if (changes.preferences !== undefined) {
      const p = changes.preferences
      if (!isCurrency(p?.currency)) throw appError('unknownCurrency')
      const minSalary =
        typeof p.minSalary === 'number' && Number.isFinite(p.minSalary) && p.minSalary > 0 ? p.minSalary : null
      Object.assign(values, {
        countries: normalizeGeography(p.countries),
        minSalary,
        currency: p.currency,
        wishes: String(p.wishes ?? '').slice(0, WISHES_MAX_CHARS)
      })
    }
    if (changes.criteria !== undefined) values.criteria = normalizeCriteria(changes.criteria)
    if (Object.keys(values).length > 0) this.updateProfile(values)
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

  // ---- preference profiles ----

  /** Rated or noted records of this kind right now (cheap; no model involved). */
  preferenceInputCount(kind: ProfileKind): number {
    const where = kind === 'company' ? or(isNotNull(companies.rating), isNotNull(companies.note)) : jobFeedbackInput()
    return (
      this.orm
        .select({ n: count() })
        .from(kind === 'company' ? companies : jobs)
        .where(where)
        .get()?.n ?? 0
    )
  }

  /**
   * What a profile build may read: rated or noted records only, from the database, with the revision they
   * belong to. Read in one transaction, so the revision describes exactly these records. Most recently
   * rated first; at most MAX_PROFILE_RECORDS.
   */
  preferenceInputs(kind: ProfileKind): {
    revision: number
    records: (CompanyInput | JobInput)[]
    total: number
  } {
    return this.orm.transaction((tx) => {
      const revision = tx.select().from(feedbackRevisions).where(eq(feedbackRevisions.kind, kind)).get()?.revision ?? 0
      if (kind === 'company') {
        const feedback = or(isNotNull(companies.rating), isNotNull(companies.note))
        const total = tx.select({ n: count() }).from(companies).where(feedback).get()?.n ?? 0
        const rows = tx
          .select()
          .from(companies)
          .where(feedback)
          .orderBy(desc(companies.feedbackUpdatedAt), asc(companies.id))
          .limit(MAX_PROFILE_RECORDS)
          .all()
        const titles = new Map<number, string[]>()
        if (rows.length)
          for (const j of tx
            .select({ companyId: jobs.companyId, title: jobs.title })
            .from(jobs)
            .where(
              inArray(
                jobs.companyId,
                rows.map((r) => r.id)
              )
            )
            .orderBy(asc(jobs.id))
            .all())
            titles.set(j.companyId!, [...(titles.get(j.companyId!) ?? []), j.title])
        return { revision, total, records: rows.map((r) => toCompanyInput(r, titles.get(r.id) ?? [])) }
      }
      const feedback = jobFeedbackInput()
      const total = tx.select({ n: count() }).from(jobs).where(feedback).get()?.n ?? 0
      const rows = tx
        .select()
        .from(jobs)
        .where(feedback)
        .orderBy(desc(jobs.feedbackUpdatedAt), asc(jobs.id))
        .limit(MAX_PROFILE_RECORDS)
        .all()
      return { revision, total, records: rows.map(toJobInput) }
    })
  }

  /**
   * Saves a new version (next number for this kind) in one transaction. Earlier versions are kept. Stage 3.7:
   * cards the user deleted (by title key) are dropped, and the cards are cut to the places the user's own
   * preferences leave free (they may have added some during the build); `trimmed` says how many were cut.
   */
  savePreferenceProfile(
    input: {
      content: StoredProfileContent
      records: (CompanyInput | JobInput)[]
      inputRevision: number
      model: string | null
    },
    now = new Date()
  ): { profile: PreferenceProfile; trimmed: number } {
    const kind = input.content.kind
    const { id, trimmed } = this.orm.transaction((tx) => {
      const previous = tx
        .select()
        .from(preferenceProfiles)
        .where(eq(preferenceProfiles.kind, kind))
        .orderBy(desc(preferenceProfiles.version))
        .limit(1)
        .get()
      let content = input.content
      let trimmed = 0
      if (hasCards(content)) {
        const gone = new Set(this.dismissedKeys(tx, kind))
        const kept = content.answer.preferences.filter((p) => !gone.has(preferenceTitleKey(p.title)))
        const room = Math.max(0, MAX_PREFERENCES - this.customCount(tx, kind))
        trimmed = Math.max(0, kept.length - room)
        content = { ...content, answer: { ...content.answer, preferences: kept.slice(0, room) } }
      }
      const last = previous?.version
      const id = Number(
        tx
          .insert(preferenceProfiles)
          .values({
            kind,
            version: (last ?? 0) + 1,
            content,
            sourceRefs: input.records.map((r) => ({ type: kind, id: r.id })),
            snapshot: input.records,
            inputRevision: input.inputRevision,
            model: input.model,
            createdAt: now.toISOString(),
            disabled: carriedOverDisabled(previous, content)
          })
          .run().lastInsertRowid
      )
      this.bumpSetRevision(tx, kind)
      return { id, trimmed }
    })
    return {
      profile: toPreferenceProfile(
        this.orm.select().from(preferenceProfiles).where(eq(preferenceProfiles.id, id)).get()!
      )!,
      trimmed
    }
  }

  /** Latest saved version of a profile, or null. */
  latestPreferenceProfile(kind: ProfileKind): PreferenceProfile | null {
    const r = this.orm
      .select()
      .from(preferenceProfiles)
      .where(eq(preferenceProfiles.kind, kind))
      .orderBy(desc(preferenceProfiles.version))
      .limit(1)
      .get()
    return r ? toPreferenceProfile(r) : null
  }

  /**
   * Switches one preference card of a saved version on or off. A user choice: the profile content and the
   * feedback revision do not change; the preference set revision does. Returns the updated profile.
   */
  setPreferenceEnabled(profileId: number, index: number, enabled: boolean): PreferenceProfile {
    return this.orm.transaction((tx) => {
      const row = tx.select().from(preferenceProfiles).where(eq(preferenceProfiles.id, profileId)).get()
      const profile = row ? toPreferenceProfile(row) : null
      if (!row || !profile) throw appError('notFound')
      if (!hasCards(profile.content) || !Number.isInteger(index) || !profile.content.answer.preferences[index])
        throw appError('badId')
      const set = new Set(profile.disabled)
      if (enabled) set.delete(index)
      else set.add(index)
      const disabled = [...set].sort((a, b) => a - b)
      tx.update(preferenceProfiles).set({ disabled }).where(eq(preferenceProfiles.id, profileId)).run()
      this.bumpSetRevision(tx, profile.kind)
      return { ...profile, disabled }
    })
  }

  /** Saved versions of a profile (cheap; for the clean-up confirmation). */
  preferenceProfileCount(kind: ProfileKind): number {
    return (
      this.orm.select({ n: count() }).from(preferenceProfiles).where(eq(preferenceProfiles.kind, kind)).get()?.n ?? 0
    )
  }

  /**
   * Deletes every saved version of one profile, on the user's explicit request, and the list of cards the user
   * deleted from them. Ratings, notes, facts, the user's own preferences and the other profile are not touched,
   * and the feedback revision stays as it is. Search directions that used these versions keep their record but
   * lose the link. One transaction; returns how many versions were deleted.
   */
  clearPreferenceProfiles(kind: ProfileKind): number {
    return this.orm.transaction((tx) => {
      tx.delete(dismissedPreferences).where(eq(dismissedPreferences.kind, kind)).run()
      this.bumpSetRevision(tx, kind)
      const ids = tx
        .select({ id: preferenceProfiles.id })
        .from(preferenceProfiles)
        .where(eq(preferenceProfiles.kind, kind))
        .all()
        .map((r) => r.id)
      if (ids.length === 0) return 0
      const column = kind === 'company' ? searchDirections.companyProfileId : searchDirections.jobProfileId
      tx.update(searchDirections)
        .set(kind === 'company' ? { companyProfileId: null } : { jobProfileId: null })
        .where(inArray(column, ids))
        .run()
      return Number(tx.delete(preferenceProfiles).where(inArray(preferenceProfiles.id, ids)).run().changes)
    })
  }

  // ---- the effective preference set (Stage 3.7) ----

  /** Revision of the entries of one profile that the search would use; changes on every change to them. */
  preferenceSetRevision(kind: ProfileKind): number {
    return this.orm.select().from(feedbackRevisions).where(eq(feedbackRevisions.kind, kind)).get()?.setRevision ?? 0
  }

  private bumpSetRevision(q: Executor, kind: ProfileKind): void {
    q.update(feedbackRevisions)
      .set({ setRevision: sql`${feedbackRevisions.setRevision} + 1` })
      .where(eq(feedbackRevisions.kind, kind))
      .run()
  }

  /** The user's own preferences of one kind, oldest first. */
  customPreferences(kind: ProfileKind, q: Executor = this.orm): CustomPreference[] {
    return q
      .select()
      .from(customPreferences)
      .where(eq(customPreferences.kind, kind))
      .orderBy(asc(customPreferences.id))
      .all()
  }

  /** Title and conclusion of the generated cards the user deleted, so a rebuild does not suggest them again. */
  dismissedPreferences(kind: ProfileKind): { title: string; conclusion: string }[] {
    return this.orm
      .select({ title: dismissedPreferences.title, conclusion: dismissedPreferences.conclusion })
      .from(dismissedPreferences)
      .where(eq(dismissedPreferences.kind, kind))
      .orderBy(asc(dismissedPreferences.id))
      .all()
  }

  private dismissedKeys(q: Executor, kind: ProfileKind): string[] {
    return q
      .select({ key: dismissedPreferences.titleKey })
      .from(dismissedPreferences)
      .where(eq(dismissedPreferences.kind, kind))
      .all()
      .map((r) => r.key)
  }

  private customCount(q: Executor, kind: ProfileKind): number {
    return q.select({ n: count() }).from(customPreferences).where(eq(customPreferences.kind, kind)).get()?.n ?? 0
  }

  /** The entries the user manages for one profile: own preferences, then generated cards not deleted. */
  preferenceItems(kind: ProfileKind, q: Executor = this.orm): PreferenceItem[] {
    const row = q
      .select()
      .from(preferenceProfiles)
      .where(eq(preferenceProfiles.kind, kind))
      .orderBy(desc(preferenceProfiles.version))
      .limit(1)
      .get()
    return preferenceItems(
      row ? toPreferenceProfile(row) : null,
      this.customPreferences(kind, q),
      this.dismissedKeys(q, kind)
    )
  }

  /** Adds the user's own preference, switched on. Refused when the profile already has MAX_PREFERENCES entries. */
  addCustomPreference(
    kind: ProfileKind,
    text: string,
    direction: PreferenceDirection,
    now = new Date()
  ): CustomPreference {
    const clean = customText(text)
    if (!PREFERENCE_DIRECTIONS.includes(direction)) throw appError('badId')
    return this.orm.transaction((tx) => {
      if (this.preferenceItems(kind, tx).length >= MAX_PREFERENCES) throw appError('preferencesFull')
      const at = now.toISOString()
      const row = tx
        .insert(customPreferences)
        .values({ kind, text: clean, direction, enabled: true, createdAt: at, updatedAt: at })
        .returning()
        .get()
      this.bumpSetRevision(tx, kind)
      return row
    })
  }

  /** Changes the text and direction of the user's own preference. */
  updateCustomPreference(id: number, text: string, direction: PreferenceDirection, now = new Date()): void {
    const clean = customText(text)
    if (!PREFERENCE_DIRECTIONS.includes(direction)) throw appError('badId')
    this.changeCustom(id, { text: clean, direction, updatedAt: now.toISOString() })
  }

  setCustomPreferenceEnabled(id: number, enabled: boolean, now = new Date()): void {
    this.changeCustom(id, { enabled, updatedAt: now.toISOString() })
  }

  private changeCustom(id: number, values: Partial<typeof customPreferences.$inferInsert>): void {
    this.orm.transaction((tx) => {
      const row = tx.select().from(customPreferences).where(eq(customPreferences.id, id)).get()
      if (!row) throw appError('notFound')
      tx.update(customPreferences).set(values).where(eq(customPreferences.id, id)).run()
      this.bumpSetRevision(tx, row.kind)
    })
  }

  /** Deletes the user's own preference; frees a place. */
  deleteCustomPreference(id: number): void {
    this.orm.transaction((tx) => {
      const row = tx.select().from(customPreferences).where(eq(customPreferences.id, id)).get()
      if (!row) throw appError('notFound')
      tx.delete(customPreferences).where(eq(customPreferences.id, id)).run()
      this.bumpSetRevision(tx, row.kind)
    })
  }

  // ---- Stage 4: interest areas ----

  /** The user's interest areas, oldest first, switched-off ones included. */
  listInterestAreas(): InterestArea[] {
    return this.orm.select().from(industries).orderBy(asc(industries.id)).all().map(toInterestArea)
  }

  /**
   * Adds an area. Without `suggestion` it is the user's own (Custom); with it, a model suggestion the user picked
   * (Generated), stored with the suggestion unchanged. Switched on. A name that matches an existing area (case,
   * punctuation and spacing ignored) is refused, switched-off areas included.
   */
  addInterestArea(
    input: InterestAreaInput,
    suggestion: InterestAreaSuggestion | null = null,
    now = new Date()
  ): InterestArea {
    const clean = cleanAreaInput(input)
    const key = interestAreaKey(clean.name)
    return this.orm.transaction((tx) => {
      if (tx.select({ id: industries.id }).from(industries).where(eq(industries.normalizedName, key)).get())
        throw appError('interestAreaExists')
      const at = now.toISOString()
      const row = tx
        .insert(industries)
        .values({
          name: clean.name,
          normalizedName: key,
          origin: suggestion ? 'model' : 'user',
          explanation: suggestion?.basis ?? '',
          description: clean.description,
          examples: clean.examples,
          suggestion,
          active: true,
          createdAt: at,
          updatedAt: at
        })
        .returning()
        .get()
      return toInterestArea(row)
    })
  }

  /**
   * Changes name, description and examples. A real change is marked with `editedAt`, so an edited generated area
   * is not shown as unchanged model output; its original suggestion and basis stay. Activity does not change.
   */
  updateInterestArea(id: number, input: InterestAreaInput, now = new Date()): void {
    const clean = cleanAreaInput(input)
    const key = interestAreaKey(clean.name)
    this.orm.transaction((tx) => {
      const row = tx.select().from(industries).where(eq(industries.id, id)).get()
      if (!row) throw appError('notFound')
      const other = tx.select({ id: industries.id }).from(industries).where(eq(industries.normalizedName, key)).get()
      if (other && other.id !== id) throw appError('interestAreaExists')
      const same =
        row.name === clean.name &&
        row.description === clean.description &&
        JSON.stringify(row.examples ?? []) === JSON.stringify(clean.examples)
      if (same) return
      const at = now.toISOString()
      tx.update(industries)
        .set({ ...clean, normalizedName: key, updatedAt: at, editedAt: at })
        .where(eq(industries.id, id))
        .run()
    })
  }

  /** Switches an area on or off; a switched-off area stays saved and is not passed to the search. */
  setInterestAreaActive(id: number, active: boolean, now = new Date()): void {
    const changed = this.orm
      .update(industries)
      .set({ active, updatedAt: now.toISOString() })
      .where(eq(industries.id, id))
      .run().changes
    if (!Number(changed)) throw appError('notFound')
  }

  deleteInterestArea(id: number): void {
    if (!Number(this.orm.delete(industries).where(eq(industries.id, id)).run().changes)) throw appError('notFound')
  }

  /**
   * Deletes a generated card of the latest version: remembered by title key, so it is hidden now and dropped from
   * later builds. The version itself (model output) is not rewritten. Frees a place.
   */
  dismissPreference(profileId: number, index: number, now = new Date()): void {
    this.orm.transaction((tx) => {
      const row = tx.select().from(preferenceProfiles).where(eq(preferenceProfiles.id, profileId)).get()
      const profile = row ? toPreferenceProfile(row) : null
      if (!row || !profile) throw appError('notFound')
      const card =
        hasCards(profile.content) && Number.isInteger(index) ? profile.content.answer.preferences[index] : null
      if (!card) throw appError('badId')
      tx.insert(dismissedPreferences)
        .values({
          kind: profile.kind,
          titleKey: preferenceTitleKey(card.title),
          title: card.title,
          conclusion: card.conclusion,
          dismissedAt: now.toISOString()
        })
        .onConflictDoNothing()
        .run()
      this.bumpSetRevision(tx, profile.kind)
    })
  }

  // ---- companies ----

  /**
   * Company statuses (and ambiguous-name marks) that go into the search prompt. Every saved company is at least
   * "known". Old status reasons are history only and are never sent (plan 3.10).
   */
  listCompanies(): CompanyListEntry[] {
    return this.orm
      .select({ name: companies.name, status: companies.status, ambiguous: companies.nameAmbiguous })
      .from(companies)
      .orderBy(asc(companies.name))
      .all()
      .map((r) =>
        r.ambiguous ? { name: r.name, status: r.status, ambiguousName: true } : { name: r.name, status: r.status }
      )
  }

  /** Status of a company by normalized name; null if there is no such company. Similar names are never merged. */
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

  /** Sets a company's status by hand, creating the company if missing. Rating and note are not touched. */
  setCompanyListStatus(name: string, status: CompanyListStatus): number {
    const id = this.companyIdFor(name, 'user')
    this.setCompanyListStatusById(id, status)
    return id
  }

  /**
   * Status of a company by id, set by hand. No reason is asked (plan 3.10); an old reason stays as history.
   * A manual status stays until the user or a newer job status changes it; "excluded" is never lifted by jobs.
   */
  setCompanyListStatusById(id: number, status: CompanyListStatus, now = new Date()): void {
    if (!COMPANY_LIST_STATUSES.includes(status)) throw appError('unknownStatus')
    this.updateCompany(id, { status, statusSource: 'manual', updatedAt: now.toISOString() })
  }

  /** Marks the company name as ambiguous (never merged with similar names) or clears the mark. */
  setCompanyNameAmbiguous(id: number, ambiguous: boolean, now = new Date()): void {
    this.updateCompany(id, { nameAmbiguous: ambiguous === true, updatedAt: now.toISOString() })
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
      description?: string | null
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
        (['website', 'product', 'industry', 'productType', 'description'] as const).some(
          (k) => k in facts && facts[k] !== before[k]
        ) ||
        ('facts' in facts && JSON.stringify(facts.facts) !== JSON.stringify(before.facts))
      if (significant && (before.rating !== null || before.note !== null)) this.bumpRevision(tx, 'company')
    })
  }

  /**
   * Basic information typed in by the user. Overwrites what is there (the user is the authority); an empty
   * value clears the field. The edited fields lose their research sources and are marked as the user's.
   */
  setCompanyBasicInfo(id: number, values: Partial<BasicValues>, now = new Date()): void {
    this.orm.transaction((tx) => {
      const row = tx.select().from(companies).where(eq(companies.id, id)).get()
      if (!row) throw appError('notFound')
      const facts = parseWith(CompanyFacts, row.facts) ?? EMPTY_COMPANY_FACTS
      const next: Partial<BasicValues> = {}
      for (const f of BASIC_FIELDS) {
        if (!(f in values)) continue
        const max = f === 'description' ? DESCRIPTION_MAX : f === 'website' ? 500 : 300
        const v =
          String(values[f] ?? '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, max) || null
        if (f === 'website' && v && !/^https?:\/\//i.test(v)) throw appError('badUrl')
        if (v !== row[f]) next[f] = v
      }
      const edited = Object.keys(next) as BasicField[]
      if (edited.length === 0) return
      const fieldSources = [
        ...facts.fieldSources.filter((s) => !edited.includes(s.field as BasicField)),
        ...edited.filter((f) => next[f]).map((f) => ({ field: f, urls: [], origin: 'user' as const }))
      ]
      const t = now.toISOString()
      tx.update(companies)
        .set({ ...next, facts: { ...facts, fieldSources }, factsUpdatedAt: t, updatedAt: t })
        .where(eq(companies.id, id))
        .run()
      if (row.rating !== null || row.note !== null) this.bumpRevision(tx, 'company')
    })
  }

  /**
   * Saves one basic-information lookup. Ambiguous or unknown companies keep their fields; only the outcome is
   * stored. Returns the outcome, the fields that changed, and (update mode) the fields kept because the user
   * changed them during the lookup.
   *
   * - Default (`replace` null): fills only fields that are still empty when saving (a value the user typed during
   *   the lookup wins), and adds confirmed stack entries that are not there yet.
   * - Update existing (`replace` = the card as it was when the lookup started): every basic field with a valid
   *   new value replaces the stored one, including text the user typed earlier, and a non-empty confirmed stack
   *   replaces the stored stack. A null value or an empty stack keeps what is there. A field (or the stack) that
   *   no longer matches the snapshot was changed meanwhile: it is kept and reported in `kept`.
   *
   * Sources and dates are recorded for every field the answer backs and that was saved. Notes, ratings, list
   * status and job links are never touched.
   */
  applyCompanyBasicInfo(
    id: number,
    answer: CompanyInfoAnswer,
    model: string | null,
    now = new Date(),
    replace: FillSnapshot | null = null
  ): { outcome: FillOutcome; filled: SourcedField[]; kept: SourcedField[]; message: string } {
    return this.orm.transaction((tx) => {
      const row = tx.select().from(companies).where(eq(companies.id, id)).get()
      if (!row) throw appError('notFound')
      const t = now.toISOString()
      const facts = parseWith(CompanyFacts, row.facts) ?? EMPTY_COMPANY_FACTS
      const status = answer.identity.status
      if (status !== 'found') {
        const outcome: FillOutcome = status === 'ambiguous' ? 'needs_clarification' : 'not_found'
        const message = answer.identity.explanation.trim().slice(0, 500)
        const lastFill: LastFill = {
          outcome,
          at: t,
          message,
          candidates: answer.identity.candidates.slice(0, 6),
          model
        }
        tx.update(companies).set({ basicInfo: lastFill }).where(eq(companies.id, id)).run()
        return { outcome, filled: [], kept: [], message }
      }

      const urlsFor = (f: SourcedField) => answer.sources.filter((s) => s.usedFor.includes(f)).map((s) => s.url)
      const next: Partial<BasicValues> = {}
      const kept: SourcedField[] = []
      /** Fields the answer backs and that were saved: their sources are recorded even when the value is the same. */
      const backed: SourcedField[] = []
      for (const f of BASIC_FIELDS) {
        const value = answer[f]?.trim() ? answer[f] : null
        if (!value) continue
        if (!replace) {
          if (!row[f]?.trim()) {
            next[f] = value
            backed.push(f)
          }
        } else if ((row[f] ?? null) !== (replace.values[f] ?? null)) kept.push(f)
        else {
          if (value !== row[f]) next[f] = value
          backed.push(f)
        }
      }
      const filled: SourcedField[] = Object.keys(next) as BasicField[]

      const toStack = (list: CompanyInfoAnswer['stack']) =>
        list.map((x) => ({
          name: x.name,
          confirmed: true,
          evidence: x.evidence.map((e) => ({ url: e.url, quote: e.quote.slice(0, 300), checkedAt: t }))
        }))
      let stack = facts.stack
      if (!replace) {
        const have = new Set(facts.stack.map((x) => x.name.toLowerCase()))
        const added = toStack(answer.stack.filter((x) => !have.has(x.name.toLowerCase())))
        if (added.length) {
          stack = [...facts.stack, ...added]
          filled.push('stack')
          backed.push('stack')
        }
      } else if (answer.stack.length) {
        if (stackKey(facts.stack) !== replace.stack) kept.push('stack')
        else {
          stack = toStack(answer.stack)
          if (stackKey(stack) !== stackKey(facts.stack)) filled.push('stack')
          backed.push('stack')
        }
      }

      const knownUrls = new Set(facts.sources.map((x) => x.url))
      const usedUrls = new Set(backed.flatMap(urlsFor))
      const sources = [
        ...facts.sources,
        ...[...usedUrls].filter((u) => !knownUrls.has(u)).map((url) => ({ url, checkedAt: t }))
      ]
      const fieldSources = [
        ...facts.fieldSources.filter((x) => !backed.includes(x.field)),
        ...backed.map((f) => ({ field: f, urls: urlsFor(f), origin: 'research' as const }))
      ]
      const after = { ...pickBasic(row), ...next }
      const missing = missingBasicFields(after)
      const outcome: FillOutcome = missing.length === 0 ? 'filled' : backed.length ? 'partial' : 'not_found'
      const message = missing.length ? `missing: ${missing.join(', ')}` : ''
      const lastFill: LastFill = { outcome, at: t, message, candidates: [], model }
      const nextFacts: CompanyFacts = {
        ...facts,
        stack,
        sources,
        fieldSources,
        unknowns: answer.unknowns.slice(0, 20)
      }
      tx.update(companies)
        .set({
          ...next,
          facts: nextFacts,
          basicInfo: lastFill,
          ...(filled.length ? { factsUpdatedAt: t, updatedAt: t } : {})
        })
        .where(eq(companies.id, id))
        .run()
      if (filled.length && (row.rating !== null || row.note !== null)) this.bumpRevision(tx, 'company')
      return { outcome, filled, kept, message }
    })
  }

  /**
   * Plan 7.17: the user picks which organisation an ambiguous name means (one of the last lookup's candidates).
   * The pick is stored as the company's identity and its website becomes the card's website (marked as the user's);
   * nothing else of the candidate, and nothing of the other candidates, is saved. Completeness is still counted from
   * the stored fields, so a website alone is "partial". Rating, note, list status and job links are not touched.
   */
  chooseCompanyCandidate(id: number, index: number, now = new Date()): void {
    this.orm.transaction((tx) => {
      const row = tx.select().from(companies).where(eq(companies.id, id)).get()
      if (!row) throw appError('notFound')
      const facts = parseWith(CompanyFacts, row.facts) ?? EMPTY_COMPANY_FACTS
      const lastFill = parseWith(LastFill, row.basicInfo)
      if (!lastFill || !needsClarification({ lastFill, facts })) throw appError('notFound')
      const pick = Number.isInteger(index) ? lastFill.candidates[index] : undefined
      if (!pick) throw appError('notFound')
      const t = now.toISOString()
      const website = pick.website && /^https?:\/\//i.test(pick.website) ? pick.website.slice(0, 500) : null
      const changes: Partial<typeof companies.$inferInsert> = {
        facts: {
          ...facts,
          identity: { name: pick.name.slice(0, 300), website, note: pick.note.slice(0, 300), chosenAt: t },
          ...(website && website !== row.website
            ? {
                fieldSources: [
                  ...facts.fieldSources.filter((s) => s.field !== 'website'),
                  { field: 'website' as const, urls: [], origin: 'user' as const }
                ]
              }
            : {})
        },
        factsUpdatedAt: t,
        updatedAt: t
      }
      if (website) changes.website = website
      tx.update(companies).set(changes).where(eq(companies.id, id)).run()
      if (row.rating !== null || row.note !== null) this.bumpRevision(tx, 'company')
    })
  }

  /** A lookup that failed (error, timeout, cancelled): only the outcome is stored; the card keeps its fields. */
  recordCompanyFillError(id: number, message: string, model: string | null, now = new Date()): void {
    const lastFill: LastFill = {
      outcome: 'error',
      at: now.toISOString(),
      message: message.slice(0, 500),
      candidates: [],
      model
    }
    this.orm.update(companies).set({ basicInfo: lastFill }).where(eq(companies.id, id)).run()
  }

  private updateCompany(id: number, values: Partial<typeof companies.$inferInsert>): void {
    const r = this.orm.update(companies).set(values).where(eq(companies.id, id)).run()
    if (Number(r.changes) === 0) throw appError('notFound')
  }

  // ---- runs ----

  startRun(
    adapter: 'codex' | 'claude' | 'fake',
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
      stopReason?: StopReason | null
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
        rawOutput: result.rawOutput ?? null,
        stopReason: result.stopReason ?? null
      })
      .where(eq(searchRuns.id, id))
      .run()
  }

  /**
   * Stage 5: the direction and the confirmed parameters of a run (one row in search_directions). The prompt is
   * stored with the run; here go the choices and how they differed from the saved settings. Large read-only
   * lists (resume text, stored roles) are kept as counts: the prompt holds what was actually sent.
   */
  recordDirection(runId: number, params: LaunchParams, changes: LaunchChange[], now = new Date()): number {
    const profileId = (block: LaunchParams['companyPreferences']) => {
      const g = block.items.find((p) => p.origin === 'generated')
      const id = g ? Number(g.key.split(':')[1]) : NaN
      return block.use && Number.isInteger(id) ? id : null
    }
    const exists = (id: number | null) =>
      id !== null &&
      this.orm.select({ id: preferenceProfiles.id }).from(preferenceProfiles).where(eq(preferenceProfiles.id, id)).get()
        ? id
        : null
    const brief: RunLaunch = {
      maxJobs: params.maxJobs,
      mode: params.direction.mode,
      direction: directionText(params.direction),
      changes,
      model: params.model,
      effort: params.effort,
      language: params.language,
      resume: params.resume ? 'included' : 'none',
      // Plan 9.1: which text was sent; the stored prompt holds the text itself.
      ...(params.resume
        ? { resumeVariant: params.resume.variant, resumeChars: sentResumeText(params.resume).length }
        : {}),
      companyPreferences: usedPreferences(params.companyPreferences).length,
      jobPreferences: usedPreferences(params.jobPreferences).length,
      areas: usedAreas(params).map((a) => a.name),
      blacklist: runBlacklist(params).map((c) => c.name),
      seenJobs: params.seenJobs.include ? params.seenJobs.items.length : 0
    }
    return Number(
      this.orm
        .insert(searchDirections)
        .values({
          runId,
          mode: params.direction.mode,
          useCompanyProfile: params.companyPreferences.use,
          companyProfileId: exists(profileId(params.companyPreferences)),
          useJobProfile: params.jobPreferences.use,
          jobProfileId: exists(profileId(params.jobPreferences)),
          useIndustries: params.areas.use,
          industries: usedAreas(params).map((a) => a.name),
          customText: directionText(params.direction),
          brief,
          createdAt: now.toISOString()
        })
        .run().lastInsertRowid
    )
  }

  /** Stage 6: the short plan of a run (planned, not done), saved before its first batch. */
  setRunPlan(directionId: number, plan: RunPlan): void {
    this.orm.update(searchDirections).set({ plan }).where(eq(searchDirections.id, directionId)).run()
  }

  /**
   * The latest directions, newest first (Stage 5 history). Stage 6: each one also carries what its run's batches
   * really did (directions with outcomes, some queries, employers looked at), kept short.
   */
  recentDirections(limit: number): LaunchHistoryItem[] {
    const rows = this.orm
      .select({
        runId: searchDirections.runId,
        at: searchDirections.createdAt,
        mode: searchDirections.mode,
        text: searchDirections.customText
      })
      .from(searchDirections)
      .orderBy(desc(searchDirections.id))
      .limit(limit)
      .all()
    return rows.map((r) => {
      const item: LaunchHistoryItem = { at: r.at, mode: r.mode, text: r.text }
      const batches = r.runId === null ? [] : this.runBatches(r.runId).filter((b) => b.status === 'done')
      if (batches.length) {
        const unique = <T>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()]
        item.done = {
          directions: unique(
            batches.flatMap((b) => b.directions),
            (d) => `${d.text.toLowerCase()}|${d.path}`
          )
            .slice(0, HISTORY_DIRECTIONS)
            .map((d) => ({ text: d.text, outcome: d.outcome, reason: d.reason })),
          queries: unique(
            batches.flatMap((b) => b.queries),
            (q) => q.toLowerCase()
          ).slice(0, HISTORY_QUERIES),
          employers: unique(
            batches.flatMap((b) => b.employersReviewed),
            (e) => companyKey(e)
          ).slice(0, HISTORY_EMPLOYERS)
        }
      }
      return item
    })
  }

  /**
   * Runs left "running" by a crash or a closed app, and their unfinished batches. What earlier batches saved
   * stays and is shown as a partial result; nothing is resumed automatically.
   */
  markInterruptedRuns(): number {
    const at = new Date().toISOString()
    return this.orm.transaction((tx) => {
      tx.update(researchSteps)
        .set({ status: 'failed', error: 'interrupted', finishedAt: at })
        .where(eq(researchSteps.status, 'running'))
        .run()
      return Number(
        tx
          .update(searchRuns)
          .set({ status: 'interrupted', finishedAt: at, stopReason: 'interrupted' })
          .where(eq(searchRuns.status, 'running'))
          .run().changes
      )
    })
  }

  // ---- Stage 6: research batches (research_steps, stage "discovery") ----

  /** Starts a batch of a run; it stays "running" until saved or failed. */
  startBatch(runId: number, directionId: number | null, now = new Date()): number {
    return Number(
      this.orm
        .insert(researchSteps)
        .values({ runId, directionId, stage: 'discovery', status: 'running', startedAt: now.toISOString() })
        .run().lastInsertRowid
    )
  }

  /** A batch that ended without a valid answer (error, stop, timeout): nothing of it is stored. */
  failBatch(stepId: number, status: 'failed' | 'cancelled', error: string, now = new Date()): void {
    this.orm
      .update(researchSteps)
      .set({ status, error, finishedAt: now.toISOString() })
      .where(eq(researchSteps.id, stepId))
      .run()
  }

  /**
   * Saves one valid batch in one transaction, before the next model call: the jobs `decide` lets through, the
   * dropped candidates and the batch record. `decide` runs inside the transaction for every job (in order), so the
   * limit check and the write see the same database. User ratings, notes, statuses and dates are never touched.
   */
  saveBatch(
    runId: number,
    stepId: number,
    batch: {
      result: SearchResult
      isDemo: boolean
      /**
       * "store" the job; "example": store it outside the active selection (closed, wrong location), not counted as
       * accepted; or drop it with this candidate record (kept in Dropped jobs with the full finding).
       */
      decide(job: JobFinding, stored: boolean): 'store' | 'example' | RejectedCandidate
      prompt: string | null
      /** Stage 8: the app's assessment of a stored job, saved for this run. */
      assess?(job: JobFinding): JobAssessment
      /** Stage 8: a company that must not be kept for watching (blacklisted for this run). */
      watchBlocked?(name: string): boolean
    },
    now = new Date()
  ): { rejected: RejectedCandidate[]; stored: number; accepted: number } {
    return this.orm.transaction((tx) => {
      const rejected: RejectedCandidate[] = [...batch.result.rejected]
      const findings = new Map<string, JobFinding>()
      let stored = 0
      let accepted = 0
      const entities: { jobId: number; change: 'new' | 'seen' }[] = []
      const jobCompanies = new Set<number>()
      for (const job of batch.result.jobs) {
        const decision = batch.decide(job, this.isStoredJob(job, tx))
        if (decision !== 'store' && decision !== 'example') {
          rejected.push(decision)
          findings.set(droppedKey(decision), job)
          continue
        }
        const saved = this.upsertJob(runId, job, batch.isDemo, false, tx)
        if (batch.assess) this.saveAssessment(tx, saved.jobId, batch.assess(job))
        // The company has a role now: it is no longer only watched.
        const companyId = tx.select({ c: jobs.companyId }).from(jobs).where(eq(jobs.id, saved.jobId)).get()?.c
        if (companyId != null) jobCompanies.add(companyId)
        entities.push({ jobId: saved.jobId, change: saved.change })
        stored++
        if (saved.change === 'new' && decision === 'store') accepted++
      }
      this.recordDropped(runId, rejected, now, findings, tx)
      const r = batch.result
      const watched = this.saveWatch(tx, runId, r.batch.watchCompanies, jobCompanies, batch, now)
      const sources = [
        ...new Set(r.jobs.flatMap((j) => [j.url, ...j.liveness.evidence.map((e) => e.url)]).filter(Boolean))
      ]
      tx.update(researchSteps)
        .set({
          status: 'done',
          queries: r.queries,
          sources,
          entities,
          exhausted: !r.batch.moreToSearch,
          result: {
            directions: r.batch.directions,
            employersReviewed: r.batch.employersReviewed,
            unknowns: r.batch.unknowns,
            moreToSearch: r.batch.moreToSearch,
            next: r.batch.next,
            watchCompanies: watched,
            notes: r.notes,
            candidates: r.jobs.length + r.rejected.length,
            accepted,
            stored,
            prompt: batch.prompt
          },
          finishedAt: now.toISOString()
        })
        .where(eq(researchSteps.id, stepId))
        .run()
      return { rejected, stored, accepted }
    })
  }

  /** Stage 8: one assessment of a job; one per run (a job found twice in a run keeps the latest). */
  private saveAssessment(tx: Executor, jobId: number, a: JobAssessment): void {
    if (a.runId !== null)
      tx.delete(jobAssessments)
        .where(and(eq(jobAssessments.jobId, jobId), eq(jobAssessments.runId, a.runId)))
        .run()
    tx.insert(jobAssessments)
      .values({
        jobId,
        runId: a.runId,
        interest: a.interest,
        constraintsFit: a.constraintsFit,
        confirmation: a.confirmation,
        reasons: a.reasons,
        components: {
          direction: a.direction,
          preferences: a.preferences,
          hardRules: a.hardRules,
          constraintNotes: a.constraintNotes
        },
        version: ASSESSMENT_VERSION,
        createdAt: a.createdAt
      })
      .run()
  }

  /** Stage 8: saves the assessment of a job checked on its own (no run). */
  saveJobAssessment(jobId: number, a: JobAssessment): void {
    this.orm.transaction((tx) => this.saveAssessment(tx, jobId, a))
  }

  /**
   * Stage 8: companies a batch keeps for watching (fitting, no matching open role). A blacklisted company, or one
   * with a job stored in this batch, is left out. The card is created when missing; its other data is not touched.
   */
  private saveWatch(
    tx: Executor,
    runId: number,
    items: { company: string; website: string | null; reason: string }[],
    jobCompanies: Set<number>,
    batch: { isDemo: boolean; watchBlocked?(name: string): boolean },
    now: Date
  ): { company: string; reason: string }[] {
    const at = now.toISOString()
    for (const id of jobCompanies) tx.update(companies).set({ watch: null }).where(eq(companies.id, id)).run()
    const out: { company: string; reason: string }[] = []
    for (const w of items) {
      const name = w.company.trim()
      if (!name || batch.watchBlocked?.(name)) continue
      const id = this.companyIdFor(name, 'search', batch.isDemo, at, tx)
      if (jobCompanies.has(id)) continue
      const row = tx.select({ website: companies.website }).from(companies).where(eq(companies.id, id)).get()
      const website = !row?.website?.trim() && w.website && /^https?:\/\//i.test(w.website) ? w.website : undefined
      const watch: CompanyWatch = { reason: w.reason.trim(), at, runId }
      tx.update(companies)
        .set({ watch, ...(website ? { website } : {}), updatedAt: at })
        .where(eq(companies.id, id))
        .run()
      out.push({ company: name, reason: watch.reason })
    }
    return out
  }

  /** Stage 8: latest assessment per job (all jobs when null), or the one of `runId` when given. */
  private assessmentsByJob(jobIds: number[] | null, runId?: number): Map<number, JobAssessment> {
    const out = new Map<number, JobAssessment>()
    if (jobIds && jobIds.length === 0) return out
    const rows = this.orm
      .select()
      .from(jobAssessments)
      .where(
        and(
          jobIds ? inArray(jobAssessments.jobId, jobIds) : undefined,
          runId !== undefined ? eq(jobAssessments.runId, runId) : undefined
        )
      )
      .orderBy(asc(jobAssessments.id))
      .all()
    for (const r of rows) {
      const a = toAssessment(r)
      if (a) out.set(r.jobId, a)
    }
    return out
  }

  /** The batches of a run, in order. */
  runBatches(runId: number): RunBatch[] {
    return this.orm
      .select()
      .from(researchSteps)
      .where(and(eq(researchSteps.runId, runId), eq(researchSteps.stage, 'discovery')))
      .orderBy(asc(researchSteps.id))
      .all()
      .map((r, i): RunBatch => {
        const x = r.result && typeof r.result === 'object' ? (r.result as Record<string, unknown>) : {}
        const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [])
        const num = (v: unknown) => (typeof v === 'number' ? v : 0)
        return {
          n: i + 1,
          status: r.status,
          directions: Array.isArray(x.directions) ? (x.directions as BatchDirection[]) : [],
          queries: Array.isArray(r.queries) ? r.queries : [],
          employersReviewed: strs(x.employersReviewed),
          unknowns: strs(x.unknowns),
          candidates: num(x.candidates),
          accepted: num(x.accepted),
          stored: num(x.stored),
          moreToSearch: x.moreToSearch === true,
          next: typeof x.next === 'string' ? x.next : '',
          watchCompanies: Array.isArray(x.watchCompanies)
            ? (x.watchCompanies as unknown[]).flatMap((w) =>
                w && typeof w === 'object' && typeof (w as { company?: unknown }).company === 'string'
                  ? [
                      {
                        company: (w as { company: string }).company,
                        reason: String((w as { reason?: unknown }).reason ?? '')
                      }
                    ]
                  : []
              )
            : [],
          error: r.error,
          startedAt: r.startedAt,
          finishedAt: r.finishedAt
        }
      })
  }

  getRun(id: number): RunSummary | null {
    const r = this.orm.select().from(searchRuns).where(eq(searchRuns.id, id)).get()
    if (!r) return null
    const runJobRows = this.orm
      .select({ job: jobs, change: runJobs.change, updates: runJobs.updates })
      .from(runJobs)
      .innerJoin(jobs, eq(jobs.id, runJobs.jobId))
      .where(eq(runJobs.runId, id))
      .orderBy(asc(jobs.id))
      .all()
    const salaries = this.salariesByJob(runJobRows.map((x) => x.job.id))
    const assessed = this.assessmentsByJob(
      runJobRows.map((x) => x.job.id),
      id
    )
    const direction = this.orm
      .select({ brief: searchDirections.brief, plan: searchDirections.plan })
      .from(searchDirections)
      .where(eq(searchDirections.runId, id))
      .orderBy(desc(searchDirections.id))
      .limit(1)
      .get()
    const launch = direction?.brief && typeof direction.brief === 'object' ? (direction.brief as RunLaunch) : null
    const plan = direction?.plan && typeof direction.plan === 'object' ? (direction.plan as RunPlan) : null
    const batches = this.runBatches(id)
    const stopReason = STOP_REASONS.find((x) => x === r.stopReason) ?? null
    return {
      id: r.id,
      launch,
      status: r.status,
      trigger: r.trigger === 'schedule' ? 'schedule' : 'manual',
      adapter: r.adapter === 'fake' || r.adapter === 'claude' ? r.adapter : 'codex',
      model: r.model,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      error: r.error,
      notes: r.notes,
      queries: Array.isArray(r.queries) ? r.queries : [],
      prompt: r.prompt,
      jobs: runJobRows.map((x): RunJob => ({
        ...toJobRow(x.job, salaries.get(x.job.id) ?? [], assessed.get(x.job.id) ?? null),
        change: x.change === 'seen' ? 'seen' : 'new',
        updates: Array.isArray(x.updates) ? (x.updates as JobUpdate[]) : []
      })),
      rejected: (Array.isArray(r.rejected) ? r.rejected : []).flatMap(readRejected),
      stopReason,
      partial: r.status !== 'completed' && r.status !== 'running' && batches.some((b) => b.status === 'done'),
      plan,
      batches,
      watch: this.runWatch(batches)
    }
  }

  /** Stage 8: the companies a run kept for watching, once each, linked to their cards. */
  private runWatch(batches: RunBatch[]): RunSummary['watch'] {
    const seen = new Set<string>()
    const out: RunSummary['watch'] = []
    for (const w of batches.flatMap((b) => b.watchCompanies)) {
      const key = companyKey(w.company)
      if (seen.has(key)) continue
      seen.add(key)
      const card = this.orm.select({ id: companies.id }).from(companies).where(eq(companies.normalizedName, key)).get()
      out.push({ companyId: card?.id ?? null, name: w.company, reason: w.reason })
    }
    return out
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
    findings = new Map<string, JobFinding>(),
    q?: Executor
  ): void {
    const t = now.toISOString()
    const write = (tx: Executor) => {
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
    }
    if (q) write(q)
    else this.orm.transaction(write)
  }

  listDropped(): DroppedJob[] {
    const cards = new Map(
      this.orm
        .select({
          id: companies.id,
          key: companies.normalizedName,
          status: companies.status,
          statusSource: companies.statusSource
        })
        .from(companies)
        .all()
        .map((c) => [c.key, { id: c.id, status: c.status, statusSource: c.statusSource }] as const)
    )
    return this.orm
      .select()
      .from(droppedJobs)
      .orderBy(desc(droppedJobs.lastSeenAt), desc(droppedJobs.id))
      .all()
      .map((r) => ({
        companyNow: cards.get(companyKey(r.company)) ?? null,
        id: r.id,
        company: r.company,
        title: r.title,
        url: r.url,
        reason: upgradeRejectedReason(r.reason) as DroppedJob['reason'],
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
    const parsed = StoredJobFinding.safeParse(r.finding)
    return parsed.success ? parsed.data : null
  }

  markDroppedRestored(id: number, jobId: number, now = new Date()): void {
    this.orm
      .update(droppedJobs)
      .set({ restoredJobId: jobId, restoredAt: now.toISOString() })
      .where(eq(droppedJobs.id, id))
      .run()
  }

  // ---- clearing data on request (Stage 3.9) ----
  //
  // Each operation runs in one transaction and leaves no reference pointing nowhere. Deleting rated or noted
  // records bumps the feedback revision of their profile (it becomes outdated). Nothing here runs on its own.

  /** How much each part holds now (for the confirmation dialogs). */
  dataSummary(): DataSummary {
    const n = (q: { get(): { n: number } | undefined }) => q.get()?.n ?? 0
    const o = this.orm
    const p = this.profileRow()
    const criteria = normalizeCriteria(p.criteria)
    return {
      companies: {
        total: n(o.select({ n: count() }).from(companies)),
        blacklisted: n(
          o
            .select({ n: count() })
            .from(companies)
            .where(inArray(companies.status, ['rejected', 'excluded']))
        ),
        withFeedback: n(
          o
            .select({ n: count() })
            .from(companies)
            .where(or(isNotNull(companies.rating), isNotNull(companies.note)))
        )
      },
      jobs: {
        total: n(o.select({ n: count() }).from(jobs)),
        withFeedback: n(
          o
            .select({ n: count() })
            .from(jobs)
            .where(or(isNotNull(jobs.rating), isNotNull(jobs.note)))
        ),
        salaryFacts: n(o.select({ n: count() }).from(salaryFacts).where(isNotNull(salaryFacts.jobId))),
        assessments: n(o.select({ n: count() }).from(jobAssessments))
      },
      dropped: { total: n(o.select({ n: count() }).from(droppedJobs)) },
      history: {
        runs: n(o.select({ n: count() }).from(searchRuns)),
        directions: n(o.select({ n: count() }).from(searchDirections)),
        steps: n(o.select({ n: count() }).from(researchSteps))
      },
      preferences: {
        versions: n(o.select({ n: count() }).from(preferenceProfiles)),
        custom: n(o.select({ n: count() }).from(customPreferences)),
        dismissed: n(o.select({ n: count() }).from(dismissedPreferences)),
        industries: n(o.select({ n: count() }).from(industries))
      },
      schedules: { total: n(o.select({ n: count() }).from(schedules)) },
      resume: { present: Boolean(p.resumeText), fileName: p.resumeFileName, summary: Boolean(p.resumeSummaryText) },
      wishes: {
        set: (Array.isArray(p.countries) && p.countries.length > 0) || p.minSalary !== null || Boolean(p.wishes.trim())
      },
      rules: { set: JSON.stringify(criteria) !== JSON.stringify(normalizeCriteria(null)) }
    }
  }

  /**
   * Found jobs with everything attached: ratings, notes, application statuses and dates, briefs, salary facts,
   * model assessments and run links. Dropped jobs that were added from "Dropped jobs" can be added again.
   * Company list statuses that only followed these jobs' application statuses are lifted; a status set by hand
   * stays. Companies themselves stay.
   */
  clearJobs(): number {
    return this.orm.transaction((tx) => this.deleteJobs(tx, null))
  }

  /** One found job and what is attached to it (see clearJobs). */
  deleteJob(id: number): void {
    this.orm.transaction((tx) => {
      if (this.deleteJobs(tx, [id]) === 0) throw appError('notFound')
    })
  }

  private deleteJobs(tx: Executor, ids: number[] | null): number {
    const where = ids ? inArray(jobs.id, ids) : undefined
    const rows = tx
      .select({ id: jobs.id, companyId: jobs.companyId, rating: jobs.rating, note: jobs.note })
      .from(jobs)
      .where(where)
      .all()
    if (rows.length === 0) return 0
    const jobIds = rows.map((r) => r.id)
    tx.delete(runJobs).where(inArray(runJobs.jobId, jobIds)).run()
    tx.delete(salaryFacts).where(inArray(salaryFacts.jobId, jobIds)).run()
    tx.delete(jobAssessments).where(inArray(jobAssessments.jobId, jobIds)).run()
    tx.update(droppedJobs)
      .set({ restoredJobId: null, restoredAt: null })
      .where(inArray(droppedJobs.restoredJobId, jobIds))
      .run()
    tx.delete(jobs).where(inArray(jobs.id, jobIds)).run()
    for (const companyId of new Set(rows.flatMap((r) => (r.companyId === null ? [] : [r.companyId]))))
      this.deriveCompanyStatus(tx, companyId)
    if (rows.some((r) => r.rating !== null || r.note !== null)) this.bumpRevision(tx, 'job')
    return rows.length
  }

  /**
   * Company cards with their ratings, notes, facts and list statuses (the blacklist too). Found jobs stay and keep
   * the company name; their link to the card is removed and is made again when a search finds them. Salary facts
   * of a job stay with the job; company-only salary facts go.
   */
  clearCompanies(): number {
    return this.orm.transaction((tx) => this.deleteCompanies(tx, null))
  }

  /** One company card (see clearCompanies). */
  deleteCompany(id: number): void {
    this.orm.transaction((tx) => {
      if (this.deleteCompanies(tx, [id]) === 0) throw appError('notFound')
    })
  }

  private deleteCompanies(tx: Executor, ids: number[] | null): number {
    const rows = tx
      .select({ id: companies.id, rating: companies.rating, note: companies.note })
      .from(companies)
      .where(ids ? inArray(companies.id, ids) : undefined)
      .all()
    if (rows.length === 0) return 0
    const companyIds = rows.map((r) => r.id)
    tx.update(jobs).set({ companyId: null }).where(inArray(jobs.companyId, companyIds)).run()
    tx.update(salaryFacts)
      .set({ companyId: null })
      .where(and(inArray(salaryFacts.companyId, companyIds), isNotNull(salaryFacts.jobId)))
      .run()
    tx.delete(salaryFacts).where(inArray(salaryFacts.companyId, companyIds)).run()
    tx.delete(companies).where(inArray(companies.id, companyIds)).run()
    if (rows.some((r) => r.rating !== null || r.note !== null)) this.bumpRevision(tx, 'company')
    return rows.length
  }

  /** Every dropped job. Found jobs (also the ones added from here) stay. */
  clearDropped(): number {
    return Number(this.orm.delete(droppedJobs).run().changes)
  }

  /**
   * Search history: runs, research series, directions and research steps. Jobs, dropped jobs and schedules stay;
   * their links to a deleted run are removed.
   */
  clearHistory(): number {
    return this.orm.transaction((tx) => this.deleteHistory(tx))
  }

  private deleteHistory(tx: Executor): number {
    tx.delete(researchSteps).run()
    tx.delete(searchDirections).run()
    tx.delete(runJobs).run()
    tx.update(jobAssessments).set({ runId: null }).run()
    tx.update(schedules).set({ lastRunId: null }).run()
    tx.update(droppedJobs).set({ lastRunId: null }).run()
    const runs = Number(tx.delete(searchRuns).run().changes)
    tx.delete(researchSeries).run()
    return runs
  }

  /**
   * Preferences: every built version of both profiles, the user's own preferences, deleted suggestions and
   * industries. Ratings and notes stay, so the profiles can be built again. Directions keep their record but lose
   * the link to a deleted version.
   */
  clearAllPreferences(): number {
    return this.orm.transaction((tx) => this.deletePreferences(tx))
  }

  private deletePreferences(tx: Executor): number {
    tx.update(searchDirections).set({ companyProfileId: null, jobProfileId: null }).run()
    const versions = Number(tx.delete(preferenceProfiles).run().changes)
    tx.delete(customPreferences).run()
    tx.delete(dismissedPreferences).run()
    tx.delete(industries).run()
    this.bumpSetRevision(tx, 'company')
    this.bumpSetRevision(tx, 'job')
    return versions
  }

  /** Every schedule; nothing else. */
  clearSchedules(): number {
    return Number(this.orm.delete(schedules).run().changes)
  }

  /** Countries, salary and wishes of "About me"; the currency stays (it always has a value). */
  clearWishes(): void {
    this.updateProfile({ countries: [], minSalary: null, wishes: '' })
  }

  /** The search rules: no hard rules and no soft preferences, never hidden defaults. */
  clearCriteria(): void {
    this.updateProfile({ criteria: normalizeCriteria(null) })
  }

  /**
   * Everything above in one transaction: jobs, companies, dropped jobs, history, preferences, schedules, resume,
   * wishes and rules. The app settings (language, theme, model) and the ChatGPT sign-in are not in the database
   * and stay. Revisions move on, so nothing built earlier counts as up to date.
   */
  clearAll(): void {
    this.orm.transaction((tx) => {
      this.deleteJobs(tx, null)
      this.deleteCompanies(tx, null)
      tx.delete(droppedJobs).run()
      this.deleteHistory(tx)
      this.deletePreferences(tx)
      tx.delete(schedules).run()
      tx.update(profile)
        .set({
          resumeFileName: null,
          resumeText: null,
          resumeUploadedAt: null,
          resumeEditedAt: null,
          ...NO_SUMMARY,
          countries: [],
          minSalary: null,
          wishes: '',
          criteria: normalizeCriteria(null),
          updatedAt: new Date().toISOString()
        })
        .where(eq(profile.id, 1))
        .run()
      this.bumpRevision(tx, 'company')
      this.bumpRevision(tx, 'job')
    })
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
  /** Whether this finding is a job already stored (same ATS id or same normalized URL): it would be "seen". */
  isStoredJob(finding: JobFinding, q: Executor = this.orm): boolean {
    const sameUrl = eq(jobs.normalizedUrl, normalizeUrl(finding.url))
    return Boolean(
      q
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          finding.atsJobId
            ? or(and(eq(jobs.atsProvider, finding.atsProvider), eq(jobs.atsJobId, finding.atsJobId)), sameUrl)
            : sameUrl
        )
        .get()
    )
  }

  upsertJob(
    runId: number | null,
    finding: JobFinding,
    isDemo: boolean,
    addedManually = false,
    q?: Executor
  ): { jobId: number; change: 'new' | 'seen'; updates: JobUpdate[] } {
    const now = new Date().toISOString()
    const normalized = normalizeUrl(finding.url)
    const write = (tx: Executor) => {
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
      this.applyFinding(tx, jobId, companyId, finding, brief, now, existing?.validitySource === 'user')

      const hasFeedback = existing !== undefined && (existing.rating !== null || existing.note !== null)
      const significant =
        existing !== undefined &&
        (existing.title !== finding.title || JSON.stringify(existing.brief) !== JSON.stringify(brief))
      if (hasFeedback && significant) this.bumpRevision(tx, 'job')

      const change = existing ? ('seen' as const) : ('new' as const)
      // Stage 6: a job found again keeps a short note of what changed significantly; none = only seen again.
      const updates = existing ? jobUpdates(existing.finding, finding) : []
      if (runId !== null)
        tx.insert(runJobs)
          .values({ runId, jobId, change, updates })
          .onConflictDoUpdate({
            target: [runJobs.runId, runJobs.jobId],
            // Found twice in one run: it stays "new" if it was new in this run, and keeps the first changes.
            set: { change: sql`${runJobs.change}`, updates: sql`${runJobs.updates}` }
          })
          .run()
      return { jobId, change, updates }
    }
    return q ? write(q) : this.orm.transaction(write)
  }

  /**
   * Plan 4.8: the stored job a link points to, if any: the same normalized URL as a job's own URL or as the link it
   * was once added by. Used before adding a job by URL, so the same link opens the stored job instead of a copy.
   */
  findJobByUrl(url: string): JobRow | null {
    const key = normalizeUrl(url)
    const r = this.orm
      .select({ id: jobs.id })
      .from(jobs)
      .where(or(eq(jobs.normalizedUrl, key), eq(jobs.sourceNormalizedUrl, key)))
      .orderBy(asc(jobs.id))
      .get()
    return r ? this.getJob(r.id) : null
  }

  /**
   * Plan 4.8: saves a job the model verified at the link the user gave. The same job is found by its ATS id, its
   * official URL or the given link (also when it was added by that link before), and updated: model-side fields are
   * refreshed, the user's stars, note, application status, dates, company link and a validity set by hand are kept,
   * as for a job a search finds again. Otherwise a new job is created. The company is linked by its exact normalized
   * name only (no research). The origin (link, official page, account, model) is stored with the job. One
   * transaction.
   */
  saveImportedJob(
    finding: JobFinding,
    origin: JobImportOrigin,
    isDemo: boolean
  ): { jobId: number; change: 'new' | 'seen' } {
    return this.orm.transaction((tx) => {
      const source = normalizeUrl(origin.sourceUrl)
      const known = this.isStoredJob(finding, tx)
      const bySource = known
        ? undefined
        : tx
            .select({ id: jobs.id, url: jobs.url })
            .from(jobs)
            .where(or(eq(jobs.sourceNormalizedUrl, source), eq(jobs.normalizedUrl, source)))
            .orderBy(asc(jobs.id))
            .get()
      // Found only by the given link: the stored record keeps its URL as its identity; the official page is kept in
      // the origin. Otherwise the finding itself is matched (ATS id or official URL) or creates a new job.
      const stored = bySource ? { ...finding, url: bySource.url } : finding
      const { jobId, change } = this.upsertJob(null, stored, isDemo, false, tx)
      tx.update(jobs).set({ importOrigin: origin, sourceNormalizedUrl: source }).where(eq(jobs.id, jobId)).run()
      return { jobId, change }
    })
  }

  /** One stored job, as the jobs list shows it; null when there is no such job. */
  getJob(id: number): JobRow | null {
    const r = this.orm.select().from(jobs).where(eq(jobs.id, id)).get()
    return r ? toJobRow(r, this.jobSalaries(id), this.assessmentsByJob([id]).get(id) ?? null) : null
  }

  /**
   * Saves the verification of one job the user added by hand. The checked record replaces the placeholders of
   * that same job (its URL stays the record's identity), so it is no longer "added manually". The user's
   * rating, note, application status, dates and company link are kept; a validity the user set is replaced only
   * by positive evidence. An empty company website is filled from the record. One transaction.
   */
  applyVerifiedJob(jobId: number, verified: JobFinding, now = new Date()): void {
    const at = now.toISOString()
    this.orm.transaction((tx) => {
      const existing = tx.select().from(jobs).where(eq(jobs.id, jobId)).get()
      if (!existing) throw appError('notFound')
      const finding: JobFinding = { ...verified, url: existing.url }
      tx.update(jobs)
        .set({ title: finding.title, techStack: finding.techStack, finding, addedManually: false })
        .where(eq(jobs.id, jobId))
        .run()
      const companyId = existing.companyId ?? this.companyIdFor(finding.company, 'search', existing.isDemo, at, tx)
      const brief = briefFromFinding(finding, at)
      this.applyFinding(tx, jobId, companyId, finding, brief, at, existing.validitySource === 'user')

      const hasFeedback = existing.rating !== null || existing.note !== null
      const significant = existing.title !== finding.title || JSON.stringify(existing.brief) !== JSON.stringify(brief)
      if (hasFeedback && significant) this.bumpRevision(tx, 'job')

      // The employer's website, as the verified posting names it, fills an empty company website.
      const company = tx.select().from(companies).where(eq(companies.id, companyId)).get()
      if (company && !company.website?.trim() && verified.companyWebsite) {
        const facts = parseWith(CompanyFacts, company.facts) ?? EMPTY_COMPANY_FACTS
        const fieldSources = [
          ...facts.fieldSources.filter((x) => x.field !== 'website'),
          { field: 'website' as const, urls: [verified.url], origin: 'research' as const }
        ]
        tx.update(companies)
          .set({
            website: verified.companyWebsite,
            facts: { ...facts, fieldSources },
            factsUpdatedAt: at,
            updatedAt: at
          })
          .where(eq(companies.id, companyId))
          .run()
        if (company.rating !== null || company.note !== null) this.bumpRevision(tx, 'company')
      }
    })
  }

  /** Model-side data of a job from a finding: brief, validity, salary facts, company link. */
  private applyFinding(
    tx: Executor,
    jobId: number,
    companyId: number,
    finding: JobFinding,
    brief: JobBrief,
    at: string,
    userSetValidity = false
  ): void {
    const validity = findingValidity(finding)
    // A validity the user set by hand is replaced only by positive evidence (open, closed, wrong location), never
    // by "unconfirmed" or "source unavailable": a page that could not be checked says nothing about such a job.
    const keepUser = userSetValidity && WEAK_VALIDITY.includes(validity)
    tx.update(jobs)
      .set({
        companyId,
        brief,
        briefUpdatedAt: at,
        ...(keepUser
          ? {}
          : {
              validity,
              validitySource: 'search' as const,
              validityReason: finding.liveness.reason,
              validityCheckedAt: at
            })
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
    return this.salariesByJob([jobId]).get(jobId) ?? []
  }

  /** Salary facts of these jobs (all jobs when null), in insertion order, keyed by job. */
  private salariesByJob(jobIds: number[] | null, q: Executor = this.orm): Map<number, SalaryFact[]> {
    const out = new Map<number, SalaryFact[]>()
    if (jobIds && jobIds.length === 0) return out
    const rows = q
      .select()
      .from(salaryFacts)
      .where(jobIds ? inArray(salaryFacts.jobId, jobIds) : isNotNull(salaryFacts.jobId))
      .orderBy(asc(salaryFacts.id))
      .all()
    for (const r of rows) {
      const list = out.get(r.jobId!) ?? []
      list.push(toSalaryFact(r))
      out.set(r.jobId!, list)
    }
    return out
  }

  /** Stage 7: the job has salary information (from its posting or from earlier research). */
  hasSalary(jobId: number, q: Executor = this.orm): boolean {
    return Boolean(q.select({ id: salaryFacts.id }).from(salaryFacts).where(eq(salaryFacts.jobId, jobId)).get())
  }

  /**
   * Stage 7: saves the salary research of one job, in one transaction. Checked again first: a job that got salary
   * information meanwhile (a search found it in the posting) is left as it is ("skipped"). Each amount keeps its
   * basis, source, quote, date and confidence; "insufficient" stores no amount. The brief, stars, note, status,
   * dates and validity are never touched.
   *
   * Plan 7.14, `refresh`: a job with known salary is researched again. Only a new "found" answer replaces the
   * amounts of earlier research (amounts from the posting stay); "insufficient" keeps every stored amount and its
   * sources, and only records the outcome of the lookup.
   */
  applySalaryResearch(
    jobId: number,
    answer: SalaryResearchAnswer,
    model: string | null,
    now = new Date(),
    refresh = false
  ): SalaryOutcome | 'skipped' {
    const at = now.toISOString()
    return this.orm.transaction((tx) => {
      if (!tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, jobId)).get()) throw appError('notFound')
      if (!refresh && this.hasSalary(jobId, tx)) return 'skipped'
      const outcome = answer.outcome === 'found' && answer.amounts.length > 0 ? 'found' : 'insufficient'
      if (outcome === 'found' && refresh)
        tx.delete(salaryFacts)
          .where(and(eq(salaryFacts.jobId, jobId), eq(salaryFacts.origin, 'research')))
          .run()
      if (outcome === 'found')
        tx.insert(salaryFacts)
          .values(
            answer.amounts.map((a) => ({
              jobId,
              kind: RESEARCH_KIND[a.basis],
              component: a.component,
              min: a.min,
              max: a.max,
              currency: a.currency,
              period: a.period,
              country: a.country,
              level: a.level,
              sources: [{ url: a.sourceUrl, checkedAt: at }],
              quote: a.quote,
              checkedAt: at,
              confidence: a.confidence,
              basis:
                a.basis === 'posting'
                  ? null
                  : {
                      comparison: a.comparison,
                      sample: a.sample,
                      differences: a.differences,
                      publishedAt: a.publishedAt
                    },
              origin: 'research' as const,
              createdAt: at
            }))
          )
          .run()
      const research: SalaryResearch = { outcome, at, message: answer.explanation, model }
      tx.update(jobs).set({ salaryResearch: research }).where(eq(jobs.id, jobId)).run()
      return outcome
    })
  }

  /** Stage 7: a failed salary research of one job; amounts stored earlier are kept. */
  recordSalaryError(jobId: number, message: string, model: string | null, now = new Date()): void {
    const research: SalaryResearch = { outcome: 'error', at: now.toISOString(), message, model }
    this.orm.update(jobs).set({ salaryResearch: research }).where(eq(jobs.id, jobId)).run()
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

  /**
   * Validity set by hand. A later search keeps it unless the posting gives positive evidence. Marking a rated
   * job as non-existent (or back) changes the job profile's inputs: such jobs are not examples of interest.
   */
  setJobValidity(id: number, validity: JobValidity, reason: string | null, now = new Date()): void {
    if (!JOB_VALIDITY.includes(validity)) throw appError('badValidity')
    this.orm.transaction((tx) => {
      const before = tx
        .select({ validity: jobs.validity, rating: jobs.rating, note: jobs.note })
        .from(jobs)
        .where(eq(jobs.id, id))
        .get()
      if (!before) throw appError('notFound')
      tx.update(jobs)
        .set({ validity, validitySource: 'user', validityReason: reason, validityCheckedAt: now.toISOString() })
        .where(eq(jobs.id, id))
        .run()
      const inputChanged = (before.validity === 'not_found') !== (validity === 'not_found')
      if (inputChanged && (before.rating !== null || before.note !== null)) this.bumpRevision(tx, 'job')
    })
  }

  listJobs(): JobRow[] {
    const salaries = this.salariesByJob(null)
    const assessed = this.assessmentsByJob(null)
    return this.orm
      .select()
      .from(jobs)
      .orderBy(desc(jobs.lastSeenAt), desc(jobs.id))
      .all()
      .map((r) => toJobRow(r, salaries.get(r.id) ?? [], assessed.get(r.id) ?? null))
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
  setJobStatus(id: number, status: JobStatus | null, day = today()): { companyChanged: boolean } {
    if (status !== null && !JOB_STATUSES.includes(status)) throw appError('unknownStatus')
    return this.orm.transaction((tx) => {
      tx.update(jobs)
        .set({
          userStatus: status,
          appliedAt: status === 'applied' ? sql`COALESCE(${jobs.appliedAt}, ${day})` : undefined,
          rejectedAt: status === 'rejected' ? sql`COALESCE(${jobs.rejectedAt}, ${day})` : undefined
        })
        .where(eq(jobs.id, id))
        .run()
      const companyId = tx.select({ companyId: jobs.companyId }).from(jobs).where(eq(jobs.id, id)).get()?.companyId
      return { companyChanged: companyId != null && this.deriveCompanyStatus(tx, companyId) }
    })
  }

  /**
   * The company's status follows its jobs' application statuses: any "interview" → interview, otherwise
   * any "applied" → applied, otherwise all jobs "rejected" → rejected (which is the blacklist). So a rejection for
   * one role never hides an active interview or application for another. The newest action wins over a status
   * set by hand, except "excluded": that is the user's explicit ban and is never lifted here.
   * When the rule no longer applies, a status it set returns to the initial "known"; a status set by hand stays.
   * Returns whether the company changed.
   */
  private deriveCompanyStatus(tx: Executor, companyId: number): boolean {
    const company = tx
      .select({ status: companies.status, source: companies.statusSource })
      .from(companies)
      .where(eq(companies.id, companyId))
      .get()
    if (!company || company.status === 'excluded') return false
    const statuses = tx
      .select({ status: jobs.userStatus })
      .from(jobs)
      .where(eq(jobs.companyId, companyId))
      .all()
      .map((r) => r.status)
    const derived: Exclude<CompanyListStatus, 'known' | 'excluded'> | null = statuses.includes('interview')
      ? 'interview'
      : statuses.includes('applied')
        ? 'applied'
        : statuses.length > 0 && statuses.every((s) => s === 'rejected')
          ? 'rejected'
          : null
    if (derived === company.status) return false
    if (derived === null && company.source !== 'jobs') return false
    const next = derived ?? 'known'
    const source = derived ? 'jobs' : null
    tx.update(companies)
      .set({ status: next, statusSource: source, updatedAt: new Date().toISOString() })
      .where(eq(companies.id, companyId))
      .run()
    return true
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

function toJobRow(
  r: typeof jobs.$inferSelect,
  salaries: SalaryFact[] = [],
  assessment: JobAssessment | null = null
): JobRow {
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
    finding: StoredJobFinding.parse(r.finding),
    companyId: r.companyId,
    rating: isJobRating(r.rating) ? r.rating : null,
    note: r.note,
    validity: JOB_VALIDITY.find((v) => v === r.validity) ?? 'unchecked',
    validitySource: r.validitySource === 'user' ? 'user' : 'search',
    validityReason: r.validityReason,
    brief: parseWith(JobBrief, r.brief),
    salaries,
    salaryResearch: parseWith(StoredSalaryResearch, r.salaryResearch),
    assessment,
    importOrigin: importOriginOf(r.importOrigin)
  }
}

/** Plan 4.8: the stored origin of a job added by URL; null when missing or not readable. */
function importOriginOf(value: unknown): JobImportOrigin | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const str = (x: unknown) => (typeof x === 'string' ? x : null)
  if (!str(v.sourceUrl) || !str(v.importedAt)) return null
  return {
    sourceUrl: str(v.sourceUrl)!,
    officialUrl: str(v.officialUrl) ?? str(v.sourceUrl)!,
    pagesRead: Array.isArray(v.pagesRead) ? v.pagesRead.filter((x): x is string => typeof x === 'string') : [],
    provider: v.provider === 'claude' ? 'claude' : 'openai',
    model: str(v.model),
    effort: str(v.effort),
    importedAt: str(v.importedAt)!,
    appSource: appSourceOf(v.appSource)
  }
}

/** Plan 4.8 addendum: data the app fetched itself for an import; null when missing or not readable. */
function appSourceOf(value: unknown): JobImportOrigin['appSource'] {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.kind !== 'ashby_api') return null
  if (typeof v.apiUrl !== 'string' || typeof v.jobUrl !== 'string' || typeof v.fetchedAt !== 'string') return null
  return { kind: 'ashby_api', apiUrl: v.apiUrl, jobUrl: v.jobUrl, fetchedAt: v.fetchedAt }
}

/** Stage 8: a stored assessment; null when it does not read as one (made by an older version). */
function toAssessment(r: typeof jobAssessments.$inferSelect): JobAssessment | null {
  const c = r.components && typeof r.components === 'object' ? (r.components as Record<string, unknown>) : {}
  const list = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : [])
  const direction = c.direction as JobAssessment['direction'] | undefined
  if (!['fits', 'unclear', 'violates'].includes(r.constraintsFit)) return null
  return {
    runId: r.runId,
    interest: r.interest,
    constraintsFit: r.constraintsFit === 'fits' ? 'fits' : r.constraintsFit === 'violates' ? 'violates' : 'unclear',
    confirmation: r.confirmation,
    reasons: Array.isArray(r.reasons) ? r.reasons : [],
    direction: direction && typeof direction.status === 'string' ? direction : { status: 'not_applicable', reason: '' },
    preferences: list<PreferenceEffect>(c.preferences),
    hardRules: list<JobAssessment['hardRules'][number]>(c.hardRules),
    constraintNotes: list<ConstraintNote>(c.constraintNotes),
    createdAt: r.createdAt
  }
}

function toSalaryFact(r: typeof salaryFacts.$inferSelect): SalaryFact {
  return {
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
    origin: r.origin === 'research' ? 'research' : 'finding',
    basis: parseWith(StoredSalaryBasisNote, r.basis)
  }
}

/** Stage 7: how a researched amount is stored. A posting amount found by research is still the posting's. */
const RESEARCH_KIND = {
  posting: 'job_posting_range',
  comparable_role: 'comparable_role',
  regional: 'market_reference'
} as const satisfies Record<SalaryAmount['basis'], SalaryKind>

function toCompanyRecord(r: typeof companies.$inferSelect, jobCount: number): CompanyRecord {
  return {
    id: r.id,
    name: r.name,
    status: COMPANY_LIST_STATUSES.find((s) => s === r.status) ?? 'known',
    statusSource: r.statusSource ?? null,
    nameAmbiguous: r.nameAmbiguous,
    legacyReason: r.reason.trim() || null,
    website: r.website,
    product: r.product,
    industry: r.industry,
    productType: r.productType,
    description: r.description,
    lastFill: parseWith(LastFill, r.basicInfo),
    watch: readWatch(r.watch),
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

/** Stage 8: companies.watch_json; null when absent or unreadable. */
function readWatch(v: unknown): CompanyWatch | null {
  if (!v || typeof v !== 'object') return null
  const w = v as Record<string, unknown>
  if (typeof w.reason !== 'string' || typeof w.at !== 'string') return null
  return { reason: w.reason, at: w.at, runId: typeof w.runId === 'number' ? w.runId : null }
}

const pickBasic = (r: typeof companies.$inferSelect): BasicValues => ({
  website: r.website,
  product: r.product,
  industry: r.industry,
  productType: r.productType,
  description: r.description
})

const clip = (text: string | null, max = 1000) => (text && text.length > max ? `${text.slice(0, max)}…` : text)
const first = (items: string[], n = 10) => items.slice(0, n).map((x) => clip(x, 300)!)

function toCompanyInput(r: typeof companies.$inferSelect, jobTitles: string[]): CompanyInput {
  const facts = parseWith(CompanyFacts, r.facts) ?? EMPTY_COMPANY_FACTS
  const input = {
    id: r.id,
    name: r.name,
    rating: isCompanyRating(r.rating) ? r.rating : null,
    note: clip(r.note),
    onlyName: false,
    website: r.website,
    product: r.product,
    industry: r.industry,
    productType: r.productType,
    description: clip(r.description, 600),
    stack: first(facts.stack.filter((s) => s.confirmed).map((s) => s.name)),
    jobTitles: first(jobTitles, 5)
  }
  // Titles of linked jobs are context, not facts about what the company does.
  input.onlyName =
    !input.note &&
    ![input.website, input.product, input.industry, input.productType, input.description].some((x) => x?.trim()) &&
    input.stack.length === 0
  return input
}

function toJobInput(r: typeof jobs.$inferSelect): JobInput {
  const brief = parseWith(JobBrief, r.brief)
  const finding = StoredJobFinding.safeParse(r.finding)
  const input: JobInput = {
    id: r.id,
    title: r.title,
    company: r.company,
    rating: isJobRating(r.rating) ? r.rating : null,
    note: clip(r.note),
    onlyName: false,
    closed: r.validity === 'closed',
    role: brief?.role ?? null,
    product: brief?.product ?? null,
    team: brief?.team ?? null,
    responsibilities: first(brief?.responsibilities ?? []),
    frontendTasks: first(brief?.frontendTasks ?? []),
    techStack: first(brief?.techStack ?? (Array.isArray(r.techStack) ? r.techStack : []), 15),
    frontendShare: brief?.frontendBackend.level ?? 'unknown',
    autonomy: brief?.autonomy ?? null,
    locations: first(
      (brief?.locations ?? []).map((l) => `${l.text} (${l.mode})`),
      5
    ),
    requirements: first(brief?.requirements ?? []),
    conditions: first(brief?.conditions ?? []),
    summary: clip(finding.success ? finding.data.summary : '', 600) ?? ''
  }
  input.onlyName =
    !input.note &&
    !input.summary.trim() &&
    ![input.role, input.product, input.team, input.autonomy].some((x) => x?.trim()) &&
    [input.responsibilities, input.frontendTasks, input.techStack, input.requirements].every((l) => l.length === 0)
  return input
}

function toPreferenceProfile(r: typeof preferenceProfiles.$inferSelect): PreferenceProfile | null {
  const content = StoredProfileContent.safeParse(r.content)
  if (!content.success) return null
  return {
    id: r.id,
    kind: r.kind,
    version: r.version,
    createdAt: r.createdAt,
    model: r.model,
    inputRevision: r.inputRevision,
    content: content.data,
    records: Array.isArray(r.snapshot) ? (r.snapshot as (CompanyInput | JobInput)[]) : [],
    disabled: Array.isArray(r.disabled) ? r.disabled.filter((i) => Number.isInteger(i)) : []
  }
}

/**
 * A rebuild keeps the user's choice: a card of the new version starts switched off when the previous version
 * had a switched-off card with the same title (case and punctuation ignored).
 */
function carriedOverDisabled(
  previous: typeof preferenceProfiles.$inferSelect | undefined,
  next: StoredProfileContent
): number[] {
  const before = previous ? toPreferenceProfile(previous) : null
  if (!before || !hasCards(before.content) || !hasCards(next) || before.disabled.length === 0) return []
  const off = new Set(
    before.disabled.flatMap((i) => {
      const card = (before.content as { answer: PreferenceCards }).answer.preferences[i]
      return card ? [preferenceTitleKey(card.title)] : []
    })
  )
  return next.answer.preferences.flatMap((p, i) => (off.has(preferenceTitleKey(p.title)) ? [i] : []))
}

/** Jobs whose rating or note feeds the job profile: rated or noted, and not marked as non-existent. */
function jobFeedbackInput() {
  return and(or(isNotNull(jobs.rating), isNotNull(jobs.note)), ne(jobs.validity, 'not_found'))
}

/** Text of the user's own preference: trimmed, not empty, not too long. */
function customText(text: unknown): string {
  const clean = typeof text === 'string' ? text.trim() : ''
  if (!clean) throw appError('preferenceEmpty')
  if (clean.length > MAX_CUSTOM_PREFERENCE_LENGTH) throw appError('preferenceTooLong')
  return clean
}

/** An interest area as the user wrote it: trimmed; empty name or values over the limits refused. */
function cleanAreaInput(input: unknown): InterestAreaInput {
  const v = (input ?? {}) as Record<string, unknown>
  const name = typeof v.name === 'string' ? v.name.trim().replace(/\s+/g, ' ') : ''
  const description = typeof v.description === 'string' ? v.description.trim() : ''
  const seen = new Set<string>()
  const examples = (Array.isArray(v.examples) ? v.examples : [])
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter((x) => {
      const key = x.toLowerCase()
      if (!x || seen.has(key)) return false
      seen.add(key)
      return true
    })
  if (!name || !interestAreaKey(name)) throw appError('interestAreaEmpty')
  if (
    name.length > MAX_AREA_NAME_LENGTH ||
    description.length > MAX_AREA_DESCRIPTION_LENGTH ||
    examples.length > MAX_AREA_EXAMPLES ||
    examples.some((x) => x.length > MAX_AREA_EXAMPLE_LENGTH)
  )
    throw appError('interestAreaTooLong')
  return { name, description, examples }
}

function toInterestArea(r: typeof industries.$inferSelect): InterestArea {
  const s = r.suggestion as Partial<InterestAreaSuggestion> | null
  const suggestion: InterestAreaSuggestion | null =
    r.origin === 'model'
      ? {
          name: typeof s?.name === 'string' ? s.name : r.name,
          basis: typeof s?.basis === 'string' ? s.basis : r.explanation,
          examples: Array.isArray(s?.examples) ? s.examples.filter((x) => typeof x === 'string') : [],
          ...(typeof s?.quote === 'string' && s.quote ? { quote: s.quote } : {})
        }
      : null
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    examples: Array.isArray(r.examples) ? r.examples : [],
    origin: r.origin === 'model' ? 'generated' : 'custom',
    suggestion,
    active: r.active,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    editedAt: r.editedAt
  }
}

/** Trimmed note; empty = no note. */
function cleanNote(note: string | null): string | null {
  const text = typeof note === 'string' ? note.trim().slice(0, 5000) : ''
  return text || null
}

/** Plan 7.10: the interest-area name of a retired domain (area names are shorter than rule items). */
function retiredAreaName(domain: string): string {
  return domain.trim().slice(0, MAX_AREA_NAME_LENGTH).trim()
}
