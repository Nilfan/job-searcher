import type { AiProvider, ChatSettings, ClaudeStatus, ModelInfo } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { createStore, useStore } from '@/shared/lib'
import type { AccountOption } from '@/shared/ui'

interface ProviderState {
  /** The account the test chat uses; null while loading. */
  provider: AiProvider | null
  /** The user's Claude Code and its sign-in; null until the first check ends. */
  claude: ClaudeStatus | null
  checking: boolean
  claudeSettings: ChatSettings
  claudeModels: ModelInfo[]
  /** How many times the user changed the account or Claude's model/effort (0 = never): each change starts a new chat. */
  changes: number
  /** The sign-in page URL printed by `claude auth login`, while it runs. */
  loginUrl: string | null
}

const store = createStore<ProviderState>(
  {
    provider: null,
    claude: null,
    checking: false,
    claudeSettings: { model: null, reasoningEffort: null },
    claudeModels: [],
    changes: 0,
    loginUrl: null
  },
  (s) => {
    void window.api.settings.getProvider().then((provider) => s.set((cur) => ({ ...cur, provider })))
    void window.api.settings.getClaudeChat().then((claudeSettings) => s.set((cur) => ({ ...cur, claudeSettings })))
    void window.api.claude.models().then((claudeModels) => s.set((cur) => ({ ...cur, claudeModels })))
    void checkClaude(false)
    onAppEvent((e) => {
      if (e.type === 'claude_login_url') s.set((cur) => ({ ...cur, loginUrl: e.url }))
    })
  }
)

/** Checks the CLI and its sign-in (no model request). `refresh` = check again, e.g. after signing in. */
export async function checkClaude(refresh = true): Promise<void> {
  store.set((cur) => ({ ...cur, checking: true }))
  try {
    const claude = await window.api.claude.status(refresh)
    store.set((cur) => ({ ...cur, claude }))
  } finally {
    store.set((cur) => ({ ...cur, checking: false }))
  }
}

/** Switches the account for the next request; sends nothing and needs no new sign-in. */
export async function setProvider(provider: AiProvider): Promise<void> {
  const saved = await window.api.settings.setProvider(provider)
  store.set((cur) => ({ ...cur, provider: saved, changes: cur.changes + 1 }))
}

export async function saveClaudeSettings(next: ChatSettings): Promise<void> {
  const claudeSettings = await window.api.settings.setClaudeChat(next)
  store.set((cur) => ({ ...cur, claudeSettings, changes: cur.changes + 1 }))
}

export function useAiProvider(): ProviderState & { claudeReady: boolean } {
  const state = useStore(store)
  return { ...state, claudeReady: state.claude?.state === 'signed_in' }
}

/** Starts the official `claude auth login` (browser sign-in) on the user's click; the status updates when it ends. */
export async function loginClaude(): Promise<void> {
  store.set((cur) => ({ ...cur, claude: { state: 'logging_in' }, loginUrl: null }))
  const claude = await window.api.claude.login()
  store.set((cur) => ({ ...cur, claude, loginUrl: null }))
}

export function cancelClaudeLogin(): void {
  void window.api.claude.cancelLogin()
}

/** Stops or resumes this app's use of Claude; the user's Claude Code sign-in is not changed. */
export async function setClaudeConnected(connected: boolean): Promise<void> {
  store.set((cur) => ({ ...cur, checking: true }))
  try {
    const claude = await window.api.claude.setConnected(connected)
    store.set((cur) => ({ ...cur, claude }))
  } finally {
    store.set((cur) => ({ ...cur, checking: false }))
  }
}

const CLAUDE_MODEL_KEYS = ['sonnet', 'opus', 'haiku', 'fable'] as const

/**
 * Plan 8.2: both AI accounts for a task's picker (`AccountModelSelect`): ChatGPT as the caller knows it (sign-in and
 * catalog come from other parts of the app) and Claude from here.
 */
export function useAccountOptions(openai: { ready: boolean; models: ModelInfo[] }): AccountOption[] {
  const { t } = useI18n()
  const { claude, claudeModels } = useStore(store)
  // Demo mode answers with the test adapter, whatever the account: no account blocks a task there.
  const { demoMode } = useAppInfo()
  return [
    {
      id: 'openai',
      label: t('provider.openai'),
      ready: openai.ready || demoMode,
      models: openai.models,
      defaultLabel: t('models.default')
    },
    {
      id: 'claude',
      label: t('provider.claude'),
      ready: claude?.state === 'signed_in' || demoMode,
      models: claudeModels,
      defaultLabel: t('models.claudeDefault'),
      describe: (m) =>
        (CLAUDE_MODEL_KEYS as readonly string[]).includes(m.slug)
          ? t(`claude.model.${m.slug as (typeof CLAUDE_MODEL_KEYS)[number]}`)
          : m.description
    }
  ]
}

/**
 * Claude's starting model and effort for a task: the ones saved for Claude ("app"), or a light pair for short web
 * lookups ("light": Haiku, low). Only a suggestion: the user sees it and can change it.
 */
export function claudeDefaults(
  mode: 'app' | 'light',
  saved: ChatSettings
): { model: string | null; effort: string | null } {
  return mode === 'light' ? { model: 'haiku', effort: 'low' } : { model: saved.model, effort: saved.reasoningEffort }
}
