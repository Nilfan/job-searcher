import type { ProfileData } from '@contract/types'
import { createStore, useStore } from '@/shared/lib'

const store = createStore<ProfileData | null>(null, (s) => void window.api.profile.get().then(s.set))

/** Resume and search preferences; null while loading. */
export function useProfile(): ProfileData | null {
  return useStore(store)
}

/** Stores the profile returned by a main-process call. */
export function setProfile(profile: ProfileData): void {
  store.set(profile)
}
