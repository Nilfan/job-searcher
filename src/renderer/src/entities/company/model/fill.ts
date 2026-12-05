import type { AiProvider } from '@contract/types'
import type { FillPlan, FillRunState } from '@contract/search/company-info-constants'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

const IDLE: FillRunState = {
  running: false,
  updateExisting: false,
  model: null,
  effort: null,
  startedAt: null,
  finishedAt: null,
  items: []
}

const store = createStore<FillRunState>(IDLE, (s) => {
  void window.api.companyInfo.state().then((state) => s.set(state))
  onAppEvent((e) => {
    if (e.type === 'company_info_state') s.set(e.state)
  })
})

/** The current or last basic-information fill, shared by all screens (it keeps running when the page changes). */
export function useCompanyFill(): FillRunState {
  return useStore(store)
}

export function planCompanyFill(ids: number[], updateExisting: boolean): Promise<FillPlan> {
  return window.api.companyInfo.plan(ids, updateExisting)
}

/** Starts the fill; resolves when every company is done. Progress arrives as `company_info_state` events. */
export async function startCompanyFill(
  ids: number[],
  model: string | null,
  effort: string | null,
  updateExisting: boolean,
  /** Plan 8.2: missing = the account selected in the menu. */
  provider?: AiProvider
): Promise<void> {
  store.set(await window.api.companyInfo.fill(ids, model, effort, updateExisting, provider))
}

export function cancelCompanyFill(): Promise<void> {
  return window.api.companyInfo.cancel()
}
