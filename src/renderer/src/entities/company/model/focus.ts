import { createStore, useStore } from '@/shared/lib'

/**
 * Plan 8.1: a request from another page to show one company in Companies (its row selected, its card open).
 * `seq` changes on every request, so asking for the same company twice still works.
 */
const store = createStore<{ id: number; seq: number } | null>(null)

export function focusCompany(id: number): void {
  store.set({ id, seq: (store.get()?.seq ?? 0) + 1 })
}

/** The latest request to show a company; the Companies page acts on each new `seq` once. */
export function useCompanyFocus(): { id: number; seq: number } | null {
  return useStore(store)
}
