import type { AppNotification } from '@contract/notifications'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

/**
 * Plan 4.8: the notification center's history, kept in main for the current run of the app (closing a dialog, a page
 * switch or a reload loses nothing). Oldest first.
 */
const store = createStore<AppNotification[]>([], (s) => {
  void window.api.notifications.list().then((list) => s.set(list))
  onAppEvent((e) => {
    if (e.type === 'notifications_changed') s.set(e.list)
  })
})

export function useNotifications(): AppNotification[] {
  return useStore(store)
}

/** Plan 4.8: dismisses one entry (its ×); every window updates through `notifications_changed`. */
export async function dismissNotification(id: number): Promise<void> {
  store.set(await window.api.notifications.dismiss(id))
}
