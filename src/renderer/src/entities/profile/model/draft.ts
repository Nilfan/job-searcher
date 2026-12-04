import { parseErrorMessage } from '@contract/errors'
import { CURRENCIES, HARD_RULE_LISTS, type Preferences, type SearchCriteria } from '@contract/search/request'
import { RESUME_MAX_CHARS, RESUME_SUMMARY_MAX_CHARS, type ProfileChanges, type ProfileData } from '@contract/types'
import type { MessageKey } from '@/shared/i18n'

export type HardList = (typeof HARD_RULE_LISTS)[number]

/** Search rules as edited: lists are text, one item per line; the main process trims and de-duplicates them. */
export interface CriteriaDraft {
  hard: Record<HardList, string>
  excludedCompanyCountries: string[]
}

/**
 * Everything About me saves with its one Save button (plan 7.6): the resume text, the wishes with geography and
 * salary, and the search rules. Uploading a resume file, interest areas and clearing data are separate actions
 * that apply at once and are not part of the draft.
 */
export interface ProfileDraft {
  /** Resume text; '' when there is no resume and none is being written. */
  resume: string
  /** Plan 9.1: the resume summary; '' when there is none (saving '' removes a saved one). */
  summary: string
  preferences: Preferences
  criteria: CriteriaDraft
}

export type DraftPart = keyof ProfileDraft

/** Fields that can show a validation error next to them. */
export type DraftField = 'resume' | 'summary' | 'minSalary' | 'currency'
export type DraftErrors = Partial<Record<DraftField, { key: MessageKey; params?: Record<string, string | number> }>>

export function criteriaToDraft(c: SearchCriteria): CriteriaDraft {
  return {
    hard: Object.fromEntries(HARD_RULE_LISTS.map((k) => [k, c.hard[k].join('\n')])) as CriteriaDraft['hard'],
    excludedCompanyCountries: c.hard.excludedCompanyCountries
  }
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

export function criteriaFromDraft(f: CriteriaDraft): SearchCriteria {
  return {
    hard: {
      targetRoles: lines(f.hard.targetRoles),
      requiredFrameworksAnyOf: lines(f.hard.requiredFrameworksAnyOf),
      excludedSeniority: lines(f.hard.excludedSeniority),
      excludedRoleTypes: lines(f.hard.excludedRoleTypes),
      excludedDomains: lines(f.hard.excludedDomains),
      excludedCompanyCountries: f.excludedCompanyCountries,
      mustNotClaim: lines(f.hard.mustNotClaim)
    }
  }
}

/** The draft of one saved part, exactly as saved. */
export function partFromProfile<P extends DraftPart>(profile: ProfileData, part: P): ProfileDraft[P] {
  const value: ProfileDraft = {
    resume: profile.resume?.text ?? '',
    summary: profile.resumeSummary?.text ?? '',
    preferences: profile.preferences,
    criteria: criteriaToDraft(profile.criteria)
  }
  return value[part]
}

export function draftFromProfile(profile: ProfileData): ProfileDraft {
  return {
    resume: partFromProfile(profile, 'resume'),
    summary: partFromProfile(profile, 'summary'),
    preferences: partFromProfile(profile, 'preferences'),
    criteria: partFromProfile(profile, 'criteria')
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The parts that differ from the saved profile, ready for `profile.save`. Compared by value, so typing a change
 * and undoing it by hand leaves nothing to save. Rule lists are compared as the lists they become.
 */
export function draftChanges(draft: ProfileDraft, saved: ProfileData): ProfileChanges {
  const changes: ProfileChanges = {}
  if (draft.resume !== (saved.resume?.text ?? '')) changes.resumeText = draft.resume
  // Plan 9.1: compared as saved (trimmed), so blank lines added at the end are not an edit.
  if (draft.summary.trim() !== (saved.resumeSummary?.text ?? '')) changes.resumeSummary = draft.summary
  if (!same(draft.preferences, saved.preferences)) changes.preferences = draft.preferences
  const criteria = criteriaFromDraft(draft.criteria)
  if (!same(criteria, saved.criteria)) changes.criteria = criteria
  return changes
}

export function hasChanges(changes: ProfileChanges): boolean {
  return Object.keys(changes).length > 0
}

/** Checks the changed parts before saving; the main process checks again. */
export function validateChanges(changes: ProfileChanges): DraftErrors {
  const errors: DraftErrors = {}
  if (changes.resumeText !== undefined) {
    const text = changes.resumeText.replace(/\r\n?/g, '\n').trim()
    if (!text) errors.resume = { key: 'profile.errorResumeEmpty' }
    else if (text.length > RESUME_MAX_CHARS)
      errors.resume = { key: 'profile.errorResumeTooLong', params: { max: RESUME_MAX_CHARS } }
  }
  if (changes.resumeSummary !== undefined && changes.resumeSummary.trim().length > RESUME_SUMMARY_MAX_CHARS)
    errors.summary = { key: 'profile.errorSummaryTooLong', params: { max: RESUME_SUMMARY_MAX_CHARS } }
  const p = changes.preferences
  if (p) {
    if (p.minSalary !== null && (!Number.isFinite(p.minSalary) || p.minSalary < 0))
      errors.minSalary = { key: 'profile.errorSalary' }
    if (!CURRENCIES.includes(p.currency)) errors.currency = { key: 'errors.unknownCurrency' }
  }
  return errors
}

/** The field a refusal from the main process belongs to, if any. */
export function fieldOfSaveError(error: unknown): DraftField | null {
  const code = parseErrorMessage(error instanceof Error ? error.message : String(error))?.code
  if (code === 'resumeEmpty' || code === 'resumeTooLong') return 'resume'
  if (code === 'summaryTooLong' || code === 'summaryNeedsResume') return 'summary'
  if (code === 'unknownCurrency') return 'currency'
  return null
}
