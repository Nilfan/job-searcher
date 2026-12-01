import type { AppInfo } from '@contract/types'
import { createStore, useStore } from '../lib'

const store = createStore<AppInfo>({ demoMode: false }, (s) => void window.api.app.info().then(s.set))

/** Facts about this app instance (e.g. demo mode), read once from the main process. */
export function useAppInfo(): AppInfo {
  return useStore(store)
}
