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
import { ImportRolesButton } from '@/features/import-role-rules'
import { ResumeSummaryCard } from '@/features/summarize-resume'
import { PreferencesForm } from '@/features/edit-preferences'
import { CompanyRestrictionsFields, MustNotClaimField, RoleRulesFields } from '@/features/edit-search-rules'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { createStore, useLeaveGuard, useStore } from '@/shared/lib'
import { CollapsibleCard } from '@/shared/ui'
import { InterestAreasBadge, InterestAreasCard } from '@/widgets/interest-areas'

/** Element to focus for each field when a save is refused. */
const FIELD_IDS: Record<DraftField, string> = {
  resume: 'profile-resume',
  summary: 'profile-summary',
  minSalary: 'profile-salary',
  currency: 'profile-currency'
}
const PARTS: DraftPart[] = ['resume', 'summary', 'preferences', 'criteria']

/** The collapsible blocks of About me, in page order (plan 7.10). */
export const PROFILE_BLOCKS = ['resume', 'wishes', 'areas', 'roleRules', 'companyRules', 'data'] as const
export type ProfileBlock = (typeof PROFILE_BLOCKS)[number]
/** The block that holds each field with a validation error. */
const BLOCK_OF: Record<DraftField, ProfileBlock> = {
  resume: 'resume',
  summary: 'resume',
  minSalary: 'wishes',
  currency: 'wishes'
}

/** Open blocks; all start closed. Kept outside the page so a link from another page can open one. */
const openBlocks = createStore<ReadonlySet<ProfileBlock>>(new Set())
const setBlockOpen = (block: ProfileBlock, open: boolean) =>
  openBlocks.set((cur) => {
    const next = new Set(cur)
    if (open) next.add(block)
    else next.delete(block)
    return next
  })

/** Opens a block of About me, e.g. for a link to the resume (plan 7.10); the caller then moves focus into it. */
export function revealProfileBlock(block: ProfileBlock): void {
  setBlockOpen(block, true)
}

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
  const open = useStore(openBlocks)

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

  /** Shows the errors, opens the blocks that hold them and moves focus to the first field with one. */
  function showErrors(found: DraftErrors) {
    setErrors(found)
    const fields = (Object.keys(FIELD_IDS) as DraftField[]).filter((f) => found[f])
    for (const f of fields) setBlockOpen(BLOCK_OF[f], true)
    if (fields[0]) requestAnimationFrame(() => document.getElementById(FIELD_IDS[fields[0]])?.focus())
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

  const block = (
    id: ProfileBlock,
    title: MessageKey,
    hint: MessageKey,
    body: React.ReactNode,
    badge?: React.ReactNode
  ) => (
    <CollapsibleCard
      id={`profile-block-${id}`}
      title={t(title)}
      description={t(hint)}
      open={open.has(id)}
      onToggle={(next) => setBlockOpen(id, next)}
      badge={badge}
    >
      {body}
    </CollapsibleCard>
  )

  // An error belongs to the value it was found in: editing that field clears it.
  const errorText = (field: DraftField) => {
    const error = errors[field]
    return error ? t(error.key, error.params) : null
  }

  return (
    <div className="section profile-page">
      <h2>{t('profile.title')}</h2>
      <p className="muted small">{t('profile.saveHint')}</p>

      {/* Plan 7.10: every block collapses; the description stays visible when it is closed. */}
      {block(
        'resume',
        'profile.block.resume',
        'profile.blockHint.resume',
        <>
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
          {/* Plan 9.1: the summary for the search, under the resume. */}
          {profile.resume && (
            <ResumeSummaryCard
              profile={profile}
              draft={draft.summary}
              onDraft={(text) => {
                edit('summary', text)
                if (errors.summary) setErrors((e) => ({ ...e, summary: undefined }))
              }}
              resumeDirty={changes.resumeText !== undefined}
              error={errorText('summary')}
              saving={saving}
            />
          )}
          {/* Plan 9.3: roles and stack from the resume into the role rules of this draft, after a review. */}
          <ImportRolesButton
            criteria={draft.criteria}
            hasResume={Boolean(profile.resume?.text.trim())}
            resumeDirty={changes.resumeText !== undefined}
            saving={saving}
            onApply={(criteria, added) => {
              edit('criteria', criteria)
              setBlockOpen('roleRules', true)
              setMessage({ ok: true, text: t('roles.import.applied', added) })
            }}
          />
          <MustNotClaimField
            value={draft.criteria}
            onChange={(criteria) => edit('criteria', criteria)}
            idPrefix="profile-rules"
          />
        </>
      )}
      {block(
        'wishes',
        'profile.block.wishes',
        'profile.blockHint.wishes',
        <PreferencesForm
          value={draft.preferences}
          onChange={(preferences) => {
            edit('preferences', preferences)
            if (errors.minSalary || errors.currency)
              setErrors((e) => ({ ...e, minSalary: undefined, currency: undefined }))
          }}
          errors={errors}
        />
      )}
      {block('areas', 'areas.title', 'profile.blockHint.areas', <InterestAreasCard />, <InterestAreasBadge />)}
      {block(
        'roleRules',
        'rules.roleTitle',
        'profile.blockHint.roleRules',
        <RoleRulesFields
          value={draft.criteria}
          onChange={(criteria) => edit('criteria', criteria)}
          idPrefix="profile-rules"
        />
      )}
      {block(
        'companyRules',
        'rules.companyTitle',
        'profile.blockHint.companyRules',
        <CompanyRestrictionsFields
          value={draft.criteria}
          onChange={(criteria) => edit('criteria', criteria)}
          idPrefix="profile-rules"
        />
      )}
      {/* Stage 3.9: each part is cleared on its own, after a confirmation. */}
      {block(
        'data',
        'data.profileTitle',
        'profile.blockHint.data',
        <>
          <p className="muted small">{t('data.profileHint')}</p>
          <div className="toolbar">
            <ClearDataButton part="resume" />
            <ClearDataButton part="wishes" />
            <ClearDataButton part="rules" />
          </div>
        </>
      )}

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
