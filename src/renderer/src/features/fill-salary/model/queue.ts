import { createStore, useStore } from '@/shared/lib'

/**
 * Plan 7.14: the salary lookup queue. Jobs are added from their rows while browsing; adding never calls the model.
 * Kept outside the page, so switching tabs, filters or sections does not lose it. A set: no duplicates.
 */
const store = createStore<ReadonlySet<number>>(new Set())

export function useSalaryQueue(): ReadonlySet<number> {
  return useStore(store)
}

/** Adds the job to the queue, or takes it out when it is already there. */
export function toggleSalaryQueue(id: number): void {
  store.set((cur) => {
    const next = new Set(cur)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
}

/** Takes these jobs out of the queue (e.g. after they were sent to research), or every job when omitted. */
export function clearSalaryQueue(ids?: readonly number[]): void {
  store.set((cur) => {
    if (!ids) return new Set()
    const next = new Set(cur)
    for (const id of ids) next.delete(id)
    return next
  })
}
