import { readFileSync, writeFileSync } from 'node:fs'
import { LANGUAGES, THEMES, type ChatSettings, type Language, type Theme } from '../shared/types'

interface StoredSettings extends ChatSettings {
  language: Language
  theme: Theme
}

const DEFAULTS: StoredSettings = { model: null, reasoningEffort: null, language: 'en', theme: 'system' }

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
        theme: THEMES.find((t) => t === raw.theme) ?? DEFAULTS.theme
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
