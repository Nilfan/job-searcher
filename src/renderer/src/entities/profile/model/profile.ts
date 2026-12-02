import type { ProfileData } from '@contract/types'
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
