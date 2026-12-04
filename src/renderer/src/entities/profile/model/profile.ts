import type { RoleImport } from '@contract/search/resume-roles'
import type { ProfileData, ResumeSummaryResult } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

const store = createStore<ProfileData | null>(null, (s) => {
  void window.api.profile.get().then(s.set)
  // Cleared from the settings (Stage 3.9), possibly in another window.
  onAppEvent((e) => {
    if (e.type === 'profile_changed') void window.api.profile.get().then(s.set)
  })
})

/** Resume and search preferences; null while loading. */
export function useProfile(): ProfileData | null {
  return useStore(store)
}

/** Stores the profile returned by a main-process call. */
export function setProfile(profile: ProfileData): void {
  store.set(profile)
}

/**
 * Plan 9.1: makes and saves the resume summary from the saved resume with the chosen model. The new profile is stored
 * at once (other windows get it through `profile_changed`).
 */
export async function summarizeResume(choice: {
  model: string | null
  effort: string | null
}): Promise<ResumeSummaryResult> {
  const result = await window.api.profile.summarizeResume(choice)
  store.set(result.profile)
  return result
}

export function cancelSummary(): Promise<void> {
  return window.api.profile.cancelSummary()
}

/** Plan 9.1: keeps an outdated summary as it is, as checked by the user. */
export async function markSummaryCurrent(): Promise<void> {
  store.set(await window.api.profile.markSummaryCurrent())
}

/** Plan 9.3: roles and technologies found in the saved original resume. Nothing is saved. */
export function importRoles(): Promise<RoleImport> {
  return window.api.profile.importRoles()
}

export function cancelImportRoles(): Promise<void> {
  return window.api.profile.cancelImportRoles()
}
