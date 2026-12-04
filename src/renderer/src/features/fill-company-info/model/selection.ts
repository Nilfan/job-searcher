import { createStore, useStore } from '@/shared/lib'

/**
 * The companies ticked for the basic information fill (plan 7.14: one selection for the list checkboxes and the
 * "Queue basic info" button of the company card, so a change in either place shows in the other at once). Kept
 * outside the page, so it survives switching tabs and sections. Ticking changes nothing about the company.
 */
const store = createStore<ReadonlySet<number>>(new Set())

export function useFillSelection(): ReadonlySet<number> {
  return useStore(store)
}

/** Ticks (`on`) or unticks these companies. */
export function setFillSelected(ids: readonly number[], on: boolean): void {
  store.set((cur) => {
    const next = new Set(cur)
    for (const id of ids) on ? next.add(id) : next.delete(id)
    return next
  })
}

export function clearFillSelection(): void {
  store.set(new Set())
}
