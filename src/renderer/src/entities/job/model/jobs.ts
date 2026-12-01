import type { JobValidity } from '@contract/search/feedback'
import type { JobDateField, JobRow, JobStatus } from '@contract/types'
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
