import { readFileSync, writeFileSync } from 'node:fs'
import {
  AI_PROVIDERS,
  LANGUAGES,
  THEMES,
  type AiProvider,
  type ChatSettings,
  type Language,
  type Theme
} from '../shared/types'

interface StoredSettings extends ChatSettings {
  language: Language
  theme: Theme
  /** Plan 8.2: the account the test chat uses. Missing in older files = ChatGPT, as before. */
  provider: AiProvider
  /** Plan 8.2: Claude's model and effort, apart from the ChatGPT ones (`model`, `reasoningEffort`). */
  claude: ChatSettings
  /** Plan 8.2: false = the user disconnected Claude from this app (their Claude Code sign-in stays). */
  claudeConnected: boolean
}

const DEFAULTS: StoredSettings = {
  model: null,
  reasoningEffort: null,
  language: 'en',
  theme: 'system',
  provider: 'openai',
  claude: { model: null, reasoningEffort: null },
  claudeConnected: true
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : null)

/** Small JSON settings file in the app's data folder. Holds no credentials. */
export class SettingsStore {
  constructor(private readonly file: string) {}

  private read(): StoredSettings {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoredSettings>
      return {
        model: typeof raw.model === 'string' ? raw.model : null,
        reasoningEffort: typeof raw.reasoningEffort === 'string' ? raw.reasoningEffort : null,
        language: LANGUAGES.find((l) => l === raw.language) ?? DEFAULTS.language,
        theme: THEMES.find((t) => t === raw.theme) ?? DEFAULTS.theme,
        provider: AI_PROVIDERS.find((p) => p === raw.provider) ?? DEFAULTS.provider,
        claude: { model: text(raw.claude?.model), reasoningEffort: text(raw.claude?.reasoningEffort) },
        claudeConnected: raw.claudeConnected !== false
      }
    } catch {
      return { ...DEFAULTS }
    }
  }

  private write(next: StoredSettings): void {
    writeFileSync(this.file, JSON.stringify(next, null, 2))
  }

  get(): ChatSettings {
    const { model, reasoningEffort } = this.read()
    return { model, reasoningEffort }
  }

  set(next: ChatSettings): ChatSettings {
    const clean: ChatSettings = {
      model: typeof next.model === 'string' && next.model ? next.model : null,
      reasoningEffort: typeof next.reasoningEffort === 'string' && next.reasoningEffort ? next.reasoningEffort : null
    }
    this.write({ ...this.read(), ...clean })
    return clean
  }

  getProvider(): AiProvider {
    return this.read().provider
  }

  setProvider(provider: AiProvider): AiProvider {
    this.write({ ...this.read(), provider })
    return provider
  }

  getClaude(): ChatSettings {
    return this.read().claude
  }

  /** Values are checked by the caller against the Claude model list. */
  setClaude(next: ChatSettings): ChatSettings {
    const claude = { model: text(next.model), reasoningEffort: text(next.reasoningEffort) }
    this.write({ ...this.read(), claude })
    return claude
  }

  getClaudeConnected(): boolean {
    return this.read().claudeConnected
  }

  setClaudeConnected(connected: boolean): boolean {
    this.write({ ...this.read(), claudeConnected: connected })
    return connected
  }

  getLanguage(): Language {
    return this.read().language
  }

  setLanguage(language: Language): Language {
    this.write({ ...this.read(), language })
    return language
  }

  getTheme(): Theme {
    return this.read().theme
  }

  setTheme(theme: Theme): Theme {
    this.write({ ...this.read(), theme })
    return theme
  }
}
