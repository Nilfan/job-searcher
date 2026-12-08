import type { JobValidity } from '@contract/search/feedback'
import type { JobImportCheck, JobImportRunning } from '@contract/search/job-import-constants'
import type { AiProvider, JobDateField, JobRow, JobStatus } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

interface JobsState {
  jobs: JobRow[]
  /** Raw error from the last load; translate it where it is shown. */
  error: unknown
}

const store = createStore<JobsState>({ jobs: [], error: null }, (s) => {
  const load = () =>
    window.api.jobs.list().then(
      (jobs) => s.set({ jobs, error: null }),
      (error: unknown) => s.set((cur) => ({ ...cur, error }))
    )
  void load()
  onAppEvent((e) => {
    if (e.type === 'jobs_changed' || e.type === 'search_finished') void load()
  })
})

/** Every found job, shared by all screens: a change made in one place shows everywhere. */
export function useJobs(): JobsState {
  return useStore(store)
}

export async function setJobStatus(id: number, status: JobStatus | null): Promise<void> {
  const jobs = await window.api.jobs.setStatus(id, status)
  store.set({ jobs, error: null })
}

/** date = YYYY-MM-DD or null to clear. */
export async function setJobDate(id: number, field: JobDateField, date: string | null): Promise<void> {
  const jobs = await window.api.jobs.setDate(id, field, date)
  store.set({ jobs, error: null })
}

export async function setJobRating(id: number, rating: number | null): Promise<void> {
  store.set({ jobs: await window.api.jobs.setRating(id, rating), error: null })
}

export async function setJobNote(id: number, note: string | null): Promise<void> {
  store.set({ jobs: await window.api.jobs.setNote(id, note), error: null })
}

export async function setJobValidity(id: number, validity: JobValidity, reason: string | null): Promise<void> {
  store.set({ jobs: await window.api.jobs.setValidity(id, validity, reason), error: null })
}

/** Verifies a job added by hand (web check of its own link). Resolves with what could not be checked. */
export async function verifyJob(id: number): Promise<string> {
  const { jobs, notes } = await window.api.jobs.verify(id)
  store.set({ jobs, error: null })
  return notes
}

export function cancelJobVerify(): Promise<void> {
  return window.api.jobs.cancelVerify()
}

const verifying = createStore<number | null>(null, (s) => {
  void window.api.jobs.verifyState().then((id) => s.set(id))
  onAppEvent((e) => {
    if (e.type === 'job_verify_state') s.set(e.jobId)
  })
})

/** The job being verified now (in any window), or null. */
export function useVerifyingJob(): number | null {
  return useStore(verifying)
}

/** Plan 4.8: checks a job link in main (E:badJobUrl otherwise) without sending anything to a model. */
export function checkJobImport(url: string): Promise<JobImportCheck> {
  return window.api.jobs.checkImport(url)
}

/**
 * Plan 4.8: starts adding (or updating) one job from its link with the chosen account and model. Resolves once the
 * task is accepted; the jobs list and the notification center get its result.
 */
export function importJob(
  url: string,
  choice: { provider: AiProvider; model: string | null; effort: string | null }
): Promise<{ url: string }> {
  return window.api.jobs.import(url, choice)
}

export function cancelJobImport(): Promise<void> {
  return window.api.jobs.cancelImport()
}

/**
 * Plan 4.8: a request to show one job in Jobs (its tab, its row open), e.g. right after it was added by URL.
 * `seq` changes on every request, so asking for the same job twice still works.
 */
const focus = createStore<{ id: number; seq: number } | null>(null)

export function focusJob(id: number): void {
  focus.set({ id, seq: (focus.get()?.seq ?? 0) + 1 })
}

/** The latest request to show a job; the Jobs page acts on each new `seq` once. */
export function useJobFocus(): { id: number; seq: number } | null {
  return useStore(focus)
}

interface ImportState {
  running: JobImportRunning | null
  /** The last import that ended in this window's lifetime, and whether it saved a job. */
  last: { url: string; saved: boolean; seq: number } | null
}

const importing = createStore<ImportState>({ running: null, last: null }, (s) => {
  void window.api.jobs.importState().then((running) => s.set((cur) => ({ ...cur, running })))
  onAppEvent((e) => {
    if (e.type === 'job_import_state') s.set((cur) => ({ ...cur, running: e.running }))
    if (e.type === 'job_import_finished')
      s.set((cur) => ({ ...cur, last: { url: e.url, saved: e.saved, seq: (cur.last?.seq ?? 0) + 1 } }))
  })
})

/** Plan 4.8: the import by URL running now (any window), and the last one that ended. */
export function useJobImport(): ImportState {
  return useStore(importing)
}
