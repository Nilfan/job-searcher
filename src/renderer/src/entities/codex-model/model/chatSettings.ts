import type { ChatSettings } from '@contract/types'
import { createStore, useStore } from '@/shared/lib'

interface ChatSettingsState {
  settings: ChatSettings
  /** How many times the user changed the settings in this session (0 = never); each change starts a new chat. */
  changes: number
}

const store = createStore<ChatSettingsState>({ settings: { model: null, reasoningEffort: null }, changes: 0 }, (s) => {
  void window.api.settings.get().then((settings) => s.set((cur) => ({ ...cur, settings })))
})

/** Saves the model and reasoning level; the main process starts a new chat thread. */
export async function saveChatSettings(next: ChatSettings): Promise<ChatSettings> {
  const settings = await window.api.settings.set(next)
  store.set((cur) => ({ settings, changes: cur.changes + 1 }))
  return settings
}

export function useChatSettings(): ChatSettingsState {
  return useStore(store)
}
