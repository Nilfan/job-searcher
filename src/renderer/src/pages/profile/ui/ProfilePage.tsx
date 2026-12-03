import { useEffect, useRef, useState } from 'react'
import type { ProfileData } from '@contract/types'
import {
  draftChanges,
  draftFromProfile,
  fieldOfSaveError,
  hasChanges,
  partFromProfile,
  setProfile,
  useProfile,
  validateChanges,
  type DraftErrors,
  type DraftField,
  type DraftPart,
  type ProfileDraft
} from '@/entities/profile'
import { ClearDataButton } from '@/features/clear-data'
import { ResumeCard } from '@/features/edit-resume'
import { PreferencesForm } from '@/features/edit-preferences'
import { SearchRulesForm } from '@/features/edit-search-rules'
import { translateError, useI18n } from '@/shared/i18n'
import { useLeaveGuard } from '@/shared/lib'
import { InterestAreasCard } from '@/widgets/interest-areas'

/** Element to focus for each field when a save is refused. */
const FIELD_IDS: Record<DraftField, string> = {
  resume: 'profile-resume',
  minSalary: 'profile-salary',
  currency: 'profile-currency'
}
const PARTS: DraftPart[] = ['resume', 'preferences', 'criteria']

export function ProfilePage() {
  const profile = useProfile()
  if (!profile) return <ProfileLoading />
  return <ProfileEditor profile={profile} />
}

function ProfileLoading() {
  const { t } = useI18n()
  return <div className="section">{t('profile.loading')}</div>
}

/**
 * About me with one Save (plan 7.6). The resume text, wishes with geography and salary, and the search rules are one
 * draft: nothing of it is saved until Save, and Save writes all changed parts together or none. Uploading a resume
 * file, interest areas and clearing data are separate actions that apply at once.
 */
function ProfileEditor(props: { profile: ProfileData }) {
  const { t, locale } = useI18n()
  const { profile } = props
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFromProfile(profile))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // A part saved elsewhere (resume upload, clearing data, another window) replaces that part of the draft; the
  // other parts keep their edits.
  const lastSaved = useRef(profile)
  useEffect(() => {
    const before = lastSaved.current
    lastSaved.current = profile
    if (before === profile) return
    const replaced = PARTS.filter(
      (part) => JSON.stringify(partFromProfile(before, part)) !== JSON.stringify(partFromProfile(profile, part))
    )
    if (replaced.length === 0) return
    setDraft((d) => {
      const next = { ...d }
      for (const part of replaced) Object.assign(next, { [part]: partFromProfile(profile, part) })
      return next
    })
  }, [profile])

  const changes = draftChanges(draft, profile)
  const dirty = hasChanges(changes)

  function discard() {
    setDraft(draftFromProfile(profile))
    setErrors({})
    setMessage(null)
  }
  useLeaveGuard('profile', dirty, discard)

  function edit<P extends DraftPart>(part: P, value: ProfileDraft[P]) {
    setDraft((d) => ({ ...d, [part]: value }))
    setMessage(null)
  }

  /** Shows the errors and moves focus to the first field with one. */
  function showErrors(found: DraftErrors) {
    setErrors(found)
    const first = (Object.keys(FIELD_IDS) as DraftField[]).find((f) => found[f])
    if (first) requestAnimationFrame(() => document.getElementById(FIELD_IDS[first])?.focus())
  }

  async function save() {
    if (saving || !dirty) return
    setMessage(null)
    const invalid = validateChanges(changes)
    if (Object.keys(invalid).length > 0) {
      showErrors(invalid)
      setMessage({ ok: false, text: t('profile.fixErrors') })
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const next = await window.api.profile.save(changes)
      lastSaved.current = next
      setProfile(next)
      // The saved values as the main process normalized them (trimmed lists, cleaned text).
      setDraft(draftFromProfile(next))
      setMessage({ ok: true, text: t('profile.saved') })
    } catch (e) {
      // The draft stays as it is, so Save can be pressed again.
      const text = translateError(t, e, locale)
      const field = fieldOfSaveError(e)
      if (field) showErrors({ [field]: { key: 'profile.errorFromSave', params: { text } } })
      setMessage({ ok: false, text: t('profile.saveFailed', { text }) })
    } finally {
      setSaving(false)
    }
  }

  // An error belongs to the value it was found in: editing that field clears it.
  const errorText = (field: DraftField) => {
    const error = errors[field]
    return error ? t(error.key, error.params) : null
  }

  return (
    <div className="section profile-page">
      <h2>{t('profile.title')}</h2>
      <p className="muted small">{t('profile.saveHint')}</p>

      <ResumeCard
        resume={profile.resume}
        draft={draft.resume}
        onDraft={(text) => {
          edit('resume', text)
          if (errors.resume) setErrors((e) => ({ ...e, resume: undefined }))
        }}
        error={errorText('resume')}
        saving={saving}
      />
      <PreferencesForm
        value={draft.preferences}
        onChange={(preferences) => {
          edit('preferences', preferences)
          if (errors.minSalary || errors.currency)
            setErrors((e) => ({ ...e, minSalary: undefined, currency: undefined }))
        }}
        errors={errors}
      />
      {/* Order (plan 7.5): wishes → interest areas → hard rules → soft preferences. */}
      <SearchRulesForm
        value={draft.criteria}
        onChange={(criteria) => edit('criteria', criteria)}
        beforeHard={<InterestAreasCard />}
      />

      {/* Stage 3.9: each part is cleared on its own, after a confirmation. */}
      <div className="card">
        <h3>{t('data.profileTitle')}</h3>
        <p className="muted small">{t('data.profileHint')}</p>
        <div className="toolbar">
          <ClearDataButton part="resume" />
          <ClearDataButton part="wishes" />
          <ClearDataButton part="rules" />
        </div>
      </div>

      {/* Plan 7.6: one Save for the page, kept in view at the bottom right while the page scrolls. */}
      <div className="save-bar" role="region" aria-label={t('profile.saveRegion')}>
        <div className={`save-bar-inner${dirty ? ' dirty' : ''}`}>
          <span className={message && !message.ok ? 'save-status error' : 'save-status'} role="status">
            {saving
              ? t('profile.saving')
              : message
                ? message.text
                : dirty
                  ? t('profile.unsaved')
                  : t('profile.allSaved')}
          </span>
          {dirty && !saving && (
            <button className="link" onClick={discard}>
              {t('profile.revert')}
            </button>
          )}
          <button className="primary" disabled={!dirty || saving} aria-busy={saving} onClick={() => void save()}>
            {saving ? t('profile.saving') : t('profile.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
