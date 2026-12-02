import type { InterestArea, InterestAreaInput } from '@contract/search/interest-areas'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

interface InterestAreasState {
  /** null until the first load finishes. */
  areas: InterestArea[] | null
  /** Raw error from the last load; translate it where it is shown. */
  error: unknown
}

const store = createStore<InterestAreasState>({ areas: null, error: null }, (s) => {
  const load = () =>
    window.api.interestAreas.list().then(
      (areas) => s.set({ areas, error: null }),
      (error: unknown) => s.set((cur) => ({ ...cur, error }))
    )
  void load()
  onAppEvent((e) => {
    // Changes from another window, and clean-ups of preferences or all data.
    if (e.type === 'interest_areas_changed') void load()
  })
})

/** The user's interest areas (Stage 4), shared by all screens. */
export function useInterestAreas(): InterestAreasState {
  return useStore(store)
}

const apply = (areas: InterestArea[]) => store.set({ areas, error: null })

/** Adds the user's own area, switched on. No model call. */
export async function addInterestArea(input: InterestAreaInput): Promise<void> {
  apply(await window.api.interestAreas.add(input))
}

export async function updateInterestArea(id: number, input: InterestAreaInput): Promise<void> {
  apply(await window.api.interestAreas.update(id, input))
}

export async function setInterestAreaActive(id: number, active: boolean): Promise<void> {
  apply(await window.api.interestAreas.setActive(id, active))
}

export async function deleteInterestArea(id: number): Promise<void> {
  apply(await window.api.interestAreas.remove(id))
}
