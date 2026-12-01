import type { AiActivity, AiKind } from '@contract/ai-activity'
import { onAppEvent } from '@/shared/api'
import { useI18n } from '@/shared/i18n'
import { createStore, useStore } from '@/shared/lib'

const store = createStore<AiActivity | null>(null, (s) => {
  void window.api.ai.current().then((a) => s.set(a))
  onAppEvent((e) => {
    if (e.type === 'ai_activity') s.set(e.activity)
  })
})

/** The ChatGPT request running now in the app (any window), or null. Only one runs at a time. */
export function useAiActivity(): AiActivity | null {
  return useStore(store)
}

/**
 * For a button that starts a ChatGPT request: `blocked` while another request runs (not the one this button
 * shows itself, `own`), with a tooltip that says what is running.
 */
export function useAiBusy(own?: AiKind): { blocked: boolean; reason: string | undefined } {
  const { t } = useI18n()
  const activity = useAiActivity()
  const blocked = activity !== null && activity.kind !== own
  return { blocked, reason: blocked ? t('ai.busyHint', { what: t(`ai.kind.${activity!.kind}`) }) : undefined }
}
