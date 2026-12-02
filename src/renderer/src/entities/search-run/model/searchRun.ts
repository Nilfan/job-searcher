import type { RunSummary, RunTrigger } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import type { MessageKey } from '@/shared/i18n'
import { createStore, useStore } from '@/shared/lib'

export type ProgressLine = { key: MessageKey; detail: string | null }

interface SearchRunState {
  /** What started the search in progress; null when none runs. */
  running: RunTrigger | null
  /** Progress of the current (or last) run, newest last. */
  progress: ProgressLine[]
  lastRun: RunSummary | null
}

// Scheduled runs have no button click: the state follows the main-process events.
const store = createStore<SearchRunState>({ running: null, progress: [], lastRun: null }, (s) => {
  void window.api.search.lastRun().then((lastRun) => s.set((cur) => ({ ...cur, lastRun })))
  void window.api.search
    .isRunning()
    .then((r) => s.set((cur) => ({ ...cur, running: cur.running ?? (r ? 'manual' : null) })))
  onAppEvent((e) => {
    if (e.type === 'search_started') s.set((cur) => ({ ...cur, running: e.trigger, progress: [] }))
    else if (e.type === 'search_progress')
      s.set((cur) => ({
        ...cur,
        progress: [...cur.progress.slice(-49), { key: `progress.${e.key}` as MessageKey, detail: e.detail }]
      }))
    else if (e.type === 'search_finished') s.set((cur) => ({ ...cur, running: null, lastRun: e.run }))
    // History or jobs cleared (Stage 3.9): the last run, or the jobs it lists, may be gone.
    else if (e.type === 'history_changed' || e.type === 'jobs_changed')
      void window.api.search.lastRun().then((lastRun) => s.set((cur) => ({ ...cur, lastRun, progress: [] })))
  })
})

/** The search in progress (manual or scheduled) and the last finished run. */
export function useSearchRun(): SearchRunState {
  return useStore(store)
}

export function cancelSearch(): void {
  void window.api.search.cancel()
}
