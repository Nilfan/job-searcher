import type { DroppedJob } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

const store = createStore<DroppedJob[]>([], (s) => {
  const load = async () => s.set(await window.api.dropped.list())
  void load()
  onAppEvent((e) => {
    if (e.type === 'search_finished' || e.type === 'jobs_changed') void load()
  })
})

export function useDroppedJobs(): DroppedJob[] {
  return useStore(store)
}

/** Adds the dropped job to "Found jobs"; main then announces `jobs_changed`, so the jobs list reloads itself. */
export async function restoreDroppedJob(id: number): Promise<void> {
  store.set(await window.api.dropped.restore(id))
}
