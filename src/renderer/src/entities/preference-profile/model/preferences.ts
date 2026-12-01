import type { ProfileKind } from '@contract/search/feedback'
import type { PreferenceDirection } from '@contract/search/preference-constants'
import type { PreferenceBuildResult, PreferenceState } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

interface PreferencesState {
  states: PreferenceState[]
  /** Raw error from the last load; translate it where it is shown. */
  error: unknown
}

const store = createStore<PreferencesState>({ states: [], error: null }, (s) => {
  const load = () =>
    window.api.preferences.state().then(
      (states) => s.set({ states, error: null }),
      (error: unknown) => s.set((cur) => ({ ...cur, error }))
    )
  void load()
  onAppEvent((e) => {
    // Ratings, notes and facts decide whether a profile is outdated; a build changes the versions.
    if (
      e.type === 'preferences_changed' ||
      e.type === 'companies_changed' ||
      e.type === 'jobs_changed' ||
      e.type === 'search_finished'
    )
      void load()
  })
})

/** Both preference profiles with their state, shared by all screens. */
export function usePreferences(): PreferencesState {
  return useStore(store)
}

export async function buildPreferences(kind: ProfileKind): Promise<PreferenceBuildResult> {
  const result = await window.api.preferences.build(kind)
  store.set({ states: await window.api.preferences.state(), error: null })
  return result
}

export function cancelPreferencesBuild(): Promise<void> {
  return window.api.preferences.cancel()
}

/** Deletes all saved versions of one profile; ratings and notes stay. */
export async function clearPreferences(kind: ProfileKind): Promise<{ deleted: number }> {
  const result = await window.api.preferences.clear(kind)
  store.set({ states: await window.api.preferences.state(), error: null })
  return result
}

/** Switches one preference card on or off; the page reloads on `preferences_changed`. */
export async function setPreferenceEnabled(profileId: number, index: number, enabled: boolean): Promise<void> {
  await window.api.preferences.setEnabled(profileId, index, enabled)
  store.set({ states: await window.api.preferences.state(), error: null })
}

async function reload(): Promise<void> {
  store.set({ states: await window.api.preferences.state(), error: null })
}

/** Deletes a generated card: hidden now and not suggested again by a rebuild. Frees a place. */
export async function dismissPreference(profileId: number, index: number): Promise<void> {
  await window.api.preferences.dismiss(profileId, index)
  await reload()
}

/** Adds the user's own preference (no model call). Refused when the profile has MAX_PREFERENCES entries. */
export async function addCustomPreference(
  kind: ProfileKind,
  text: string,
  direction: PreferenceDirection
): Promise<void> {
  await window.api.preferences.addCustom(kind, text, direction)
  await reload()
}

export async function updateCustomPreference(id: number, text: string, direction: PreferenceDirection): Promise<void> {
  await window.api.preferences.updateCustom(id, text, direction)
  await reload()
}

export async function setCustomPreferenceEnabled(id: number, enabled: boolean): Promise<void> {
  await window.api.preferences.setCustomEnabled(id, enabled)
  await reload()
}

export async function deleteCustomPreference(id: number): Promise<void> {
  await window.api.preferences.deleteCustom(id)
  await reload()
}
