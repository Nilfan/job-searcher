import type { AiProvider } from '@contract/types'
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

/** Plan 7.14: `refresh` also plans the jobs whose salary is already known (looked up again). */
export function planSalary(ids: number[], refresh: boolean): Promise<SalaryPlan> {
  return window.api.salary.plan(ids, refresh)
}

/** Starts the research; resolves when every job is done. Progress arrives as `salary_state` events. */
export async function startSalary(
  ids: number[],
  model: string | null,
  effort: string | null,
  refresh: boolean,
  /** Plan 8.2: missing = the account selected in the menu. */
  provider?: AiProvider
): Promise<void> {
  store.set(await window.api.salary.fill(ids, model, effort, refresh, provider))
}

export function cancelSalary(): Promise<void> {
  return window.api.salary.cancel()
}
