import type { DataPart, DataSummary } from '@contract/data'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

/** Counts of every part, kept fresh by the change events, so empty parts can show disabled buttons. */
const store = createStore<DataSummary | null>(null, (s) => {
  const load = () => void window.api.data.summary().then(s.set)
  load()
  onAppEvent((e) => {
    if (
      e.type === 'jobs_changed' ||
      e.type === 'companies_changed' ||
      e.type === 'dropped_changed' ||
      e.type === 'history_changed' ||
      e.type === 'preferences_changed' ||
      e.type === 'schedules_changed' ||
      e.type === 'profile_changed' ||
      e.type === 'search_finished'
    )
      load()
  })
})

export function useDataSummary(): DataSummary | null {
  return useStore(store)
}

/** Reads the counts again (right before a confirmation shows them). */
export async function refreshDataSummary(): Promise<DataSummary> {
  const summary = await window.api.data.summary()
  store.set(summary)
  return summary
}

/** Clears one part; main refuses while a ChatGPT task touching it runs, and tells every window to reload. */
export async function clearData(part: DataPart): Promise<void> {
  store.set(await window.api.data.clear(part))
}
