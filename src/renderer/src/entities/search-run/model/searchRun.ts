import type { LaunchParams, LaunchPreview, LaunchState, SavableBlock } from '@contract/search/launch'
import type { RunSummary, RunTrigger } from '@contract/types'
import type { ProgressKey } from '@contract/errors'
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

/** A progress event as a line; Stage 6 "stop" names the reason, an empty "plan" means automatic directions. */
function progressLine(key: ProgressKey, detail: string | null): ProgressLine {
  if (key === 'stop') return { key: `run.stop.${detail}` as MessageKey, detail: null }
  if (key === 'plan' && !detail) return { key: 'progress.planAuto', detail: null }
  // Plan 7.14: a free search has no direction at all.
  if (key === 'plan' && detail === 'free|') return { key: 'progress.planFree', detail: null }
  if (key === 'focus') {
    // "direction|text", "next|text" or "auto|": what the current batch is asked to check.
    const [kind, ...rest] = (detail ?? 'auto|').split('|')
    const text = rest.join('|').trim()
    const known = (kind === 'direction' || kind === 'next') && text
    return { key: known ? `progress.focus.${kind}` : 'progress.focus.auto', detail: known ? text : null }
  }
  return { key: `progress.${key}` as MessageKey, detail }
}

/**
 * Stage 6: the current state of a running search from its progress lines: batch "n/max", accepted "new/limit"
 * and processed candidates. Null before the first batch.
 */
export function liveTally(progress: ProgressLine[]): { batch: string; accepted: string; candidates: string } | null {
  const last = (key: MessageKey) => progress.findLast((p) => p.key === key)?.detail ?? null
  const batch = last('progress.batch')
  if (!batch) return null
  return { batch, accepted: last('progress.accepted') ?? '0', candidates: last('progress.candidates') ?? '0' }
}

/**
 * Plan 8.1: what the running batch is checking, from its "focus" line: the direction or the suggested next step
 * (full text, shorten it where shown), or "auto" while the model chooses. Null before the first batch.
 */
export function currentFocus(progress: ProgressLine[]): ProgressLine | null {
  return progress.findLast((p) => p.key.startsWith('progress.focus.')) ?? null
}

/** About `words` words of a direction for one short line; the full text goes into its tooltip. */
export function shortDirection(text: string, words = 6): string {
  const first = text.split('\n')[0].split(/[;:]/)[0].trim()
  const parts = first.split(/\s+/).filter(Boolean)
  if (parts.length > words) return `${parts.slice(0, words).join(' ')}…`
  return first === text.trim() ? first : `${first}…`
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
      s.set((cur) => ({ ...cur, progress: [...cur.progress.slice(-49), progressLine(e.key, e.detail)] }))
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

// ---- Stage 5: the "Search parameters" dialog ----

export const loadLaunchState = (): Promise<LaunchState> => window.api.search.launchState()
export const previewLaunch = (draft: LaunchParams, fingerprint: string): Promise<LaunchPreview> =>
  window.api.search.preview(draft, fingerprint)
/** Sends exactly the confirmed snapshot; resolves when the run ends. */
export const startLaunch = (previewId: string): Promise<RunSummary> => window.api.search.start(previewId)
export const suggestDirections = (draft: LaunchParams) => window.api.search.suggestDirections(draft)
export const cancelDirections = (): Promise<void> => window.api.search.cancelDirections()
export const saveLaunchBlock = (block: SavableBlock, draft: LaunchParams) => window.api.search.saveBlock(block, draft)
