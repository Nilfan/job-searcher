import type { SalaryPlan, SalaryRunState } from '@contract/search/salary-constants'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

const IDLE: SalaryRunState = { running: false, model: null, effort: null, startedAt: null, finishedAt: null, items: [] }

const store = createStore<SalaryRunState>(IDLE, (s) => {
  void window.api.salary.state().then((state) => s.set(state))
  onAppEvent((e) => {
    if (e.type === 'salary_state') s.set(e.state)
  })
})

/** The current or last salary research (Stage 7), shared by all screens; it keeps running when the page changes. */
export function useSalaryRun(): SalaryRunState {
  return useStore(store)
}

export function planSalary(ids: number[]): Promise<SalaryPlan> {
  return window.api.salary.plan(ids)
}

/** Starts the research; resolves when every job is done. Progress arrives as `salary_state` events. */
export async function startSalary(ids: number[], model: string | null, effort: string | null): Promise<void> {
  store.set(await window.api.salary.fill(ids, model, effort))
}

export function cancelSalary(): Promise<void> {
  return window.api.salary.cancel()
}
