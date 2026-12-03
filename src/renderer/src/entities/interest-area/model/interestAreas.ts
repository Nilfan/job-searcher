import type {
  InterestArea,
  InterestAreaInput,
  InterestAreaSuggestResult,
  InterestAreaSuggestState
} from '@contract/search/interest-areas'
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

// ---- 4.2–4.3: suggestions waiting for the user's choice (kept in the main process, shared by all windows) ----

const EMPTY_SUGGEST: InterestAreaSuggestState = { running: false, suggestions: [], missing: [], at: null }

const suggestStore = createStore<InterestAreaSuggestState>(EMPTY_SUGGEST, (s) => {
  const load = () =>
    window.api.interestAreas.suggestState().then(
      (state) => s.set(state),
      () => {}
    )
  void load()
  onAppEvent((e) => {
    if (e.type === 'interest_areas_changed') void load()
  })
})

export function useAreaSuggestions(): InterestAreaSuggestState {
  return useStore(suggestStore)
}

/** "Suggest areas from my experience". Nothing is saved until the user picks suggestions. */
export function suggestInterestAreas(): Promise<InterestAreaSuggestResult> {
  return window.api.interestAreas.suggest()
}

export function cancelAreaSuggestions(): Promise<void> {
  return window.api.interestAreas.cancelSuggest()
}

export async function pickAreaSuggestions(at: string, indexes: number[]): Promise<{ added: number; skipped: number }> {
  const result = await window.api.interestAreas.pickSuggestions(at, indexes)
  apply(await window.api.interestAreas.list())
  suggestStore.set(await window.api.interestAreas.suggestState())
  return result
}

export async function dismissAreaSuggestions(): Promise<void> {
  await window.api.interestAreas.dismissSuggestions()
  suggestStore.set(EMPTY_SUGGEST)
}
