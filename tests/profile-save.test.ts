import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import {
  draftChanges,
  draftFromProfile,
  fieldOfSaveError,
  hasChanges,
  validateChanges
} from '../src/renderer/src/entities/profile/model/draft'
import { RESUME_MAX_CHARS } from '../src/shared/types'

// Plan 7.6: About me has one Save; all changed parts are written together or none.

let dir: string
let db: AppDb

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-profile-save-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('AppDb.saveProfile', () => {
  it('saves every changed part in one go', () => {
    const before = db.getProfile()
    db.saveProfile({
      resumeText: '  My resume  ',
      preferences: { ...before.preferences, wishes: 'Product teams', minSalary: 90000 },
      criteria: { ...before.criteria, hard: { ...before.criteria.hard, excludedDomains: ['casino', 'casino'] } }
    })
    const after = db.getProfile()
    expect(after.resume?.text).toBe('My resume')
    expect(after.resume?.editedAt).not.toBeNull()
    expect(after.preferences).toMatchObject({ wishes: 'Product teams', minSalary: 90000 })
    expect(after.criteria.hard.excludedDomains).toEqual(['casino'])
  })

  it('saves nothing when one part is refused', () => {
    const before = db.getProfile()
    expect(() =>
      db.saveProfile({
        resumeText: '   ',
        preferences: { ...before.preferences, wishes: 'Changed' },
        criteria: { ...before.criteria, hard: { ...before.criteria.hard, excludedDomains: ['casino'] } }
      })
    ).toThrow(/E:resumeEmpty/)
    expect(() =>
      db.saveProfile({ resumeText: 'Fine', preferences: { ...before.preferences, currency: 'XYZ' as never } })
    ).toThrow(/E:unknownCurrency/)
    expect(db.getProfile()).toEqual(before)
  })

  it('leaves parts that are not passed as they are, the resume edit time included', () => {
    db.saveProfile({ resumeText: 'Typed resume' })
    const typed = db.getProfile().resume
    db.saveProfile({ preferences: { ...db.getProfile().preferences, wishes: 'Only wishes' } })
    expect(db.getProfile().resume).toEqual(typed)
    expect(db.getProfile().preferences.wishes).toBe('Only wishes')
  })
})

describe('About me draft', () => {
  it('has no changes when values are typed and then put back', () => {
    const saved = db.getProfile()
    const draft = draftFromProfile(saved)
    expect(hasChanges(draftChanges(draft, saved))).toBe(false)
    const edited = { ...draft, preferences: { ...draft.preferences, wishes: 'x' } }
    expect(draftChanges(edited, saved)).toEqual({ preferences: edited.preferences })
    const back = { ...edited, preferences: { ...edited.preferences, wishes: saved.preferences.wishes } }
    expect(hasChanges(draftChanges(back, saved))).toBe(false)
  })

  it('compares rule lists as the lists they become', () => {
    const saved = db.getProfile()
    const draft = draftFromProfile(saved)
    const spaced = {
      ...draft,
      criteria: {
        ...draft.criteria,
        hard: { ...draft.criteria.hard, excludedDomains: `\n  ${draft.criteria.hard.excludedDomains}  \n\n` }
      }
    }
    expect(draftChanges(spaced, saved).criteria).toBeUndefined()
  })

  it('validates only changed parts and maps refusals to fields', () => {
    const saved = db.getProfile()
    const draft = draftFromProfile(saved)
    // No resume and an empty text: nothing to save, nothing to complain about.
    expect(validateChanges(draftChanges(draft, saved))).toEqual({})
    db.saveProfile({ resumeText: 'Resume' })
    const withResume = db.getProfile()
    const cleared = { ...draftFromProfile(withResume), resume: '  ' }
    expect(validateChanges(draftChanges(cleared, withResume)).resume?.key).toBe('profile.errorResumeEmpty')
    const long = { ...draftFromProfile(withResume), resume: 'x'.repeat(RESUME_MAX_CHARS + 1) }
    expect(validateChanges(draftChanges(long, withResume)).resume?.key).toBe('profile.errorResumeTooLong')
    const negative = { ...draft, preferences: { ...draft.preferences, minSalary: -1 } }
    expect(validateChanges(draftChanges(negative, saved)).minSalary?.key).toBe('profile.errorSalary')

    expect(fieldOfSaveError(new Error("Error invoking remote method 'profile:save': Error: E:resumeEmpty"))).toBe(
      'resume'
    )
    expect(fieldOfSaveError(new Error('E:unknownCurrency'))).toBe('currency')
    expect(fieldOfSaveError(new Error('disk full'))).toBeNull()
  })
})
