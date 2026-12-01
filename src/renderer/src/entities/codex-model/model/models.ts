import { useEffect } from 'react'
import type { ModelInfo } from '@contract/types'
import { createStore, useStore } from '@/shared/lib'

interface ModelsState {
  models: ModelInfo[]
  /** Raw error from the last load; translate it where it is shown. */
  error: unknown
}

const store = createStore<ModelsState>({ models: [], error: null })
/** Sign-in state the catalog was last loaded for; several components call `useModels` with the same value. */
let loadedFor: boolean | null = null

/** The Codex model catalog. It is requested only after an explicit sign-in, and cleared on sign-out. */
export function useModels(signedIn: boolean): ModelsState {
  useEffect(() => {
    if (loadedFor === signedIn) return
    loadedFor = signedIn
    if (!signedIn) {
      store.set({ models: [], error: null })
      return
    }
    store.set((s) => ({ ...s, error: null }))
    window.api.models.list().then(
      (models) => store.set({ models, error: null }),
      (error: unknown) => store.set((s) => ({ ...s, error }))
    )
  }, [signedIn])
  return useStore(store)
}

export function findModel(models: ModelInfo[], slug: string | null): ModelInfo | undefined {
  return models.find((m) => m.slug === slug)
}
