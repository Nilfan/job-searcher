import type { ChildProcess } from 'node:child_process'
import type { AuthMode, AuthStatus } from '../shared/types'
import { runCodex, spawnCodex } from './codex-cli'

const LOGIN_TIMEOUT_MS = 10 * 60_000

export function parseAuthMode(text: string): AuthMode {
  if (/chatgpt/i.test(text)) return 'chatgpt'
  if (/api key/i.test(text)) return 'api_key'
  return 'unknown'
}

/** First https URL printed by `codex login` (the sign-in page), if any. */
export function extractLoginUrl(text: string): string | null {
  return text.match(/https:\/\/[^\s"'<>]+/)?.[0] ?? null
}

/**
 * Explicit sign-in for the app's own Codex home.
 * The app only reports and drives the official CLI; it never reads or stores credentials itself.
 */
export class CodexAuth {
  private loginProcess: ChildProcess | null = null

  constructor(private readonly codexHome: string) {}

  get loginInProgress(): boolean {
    return this.loginProcess !== null
  }

  async status(): Promise<AuthStatus> {
    if (this.loginProcess) return { state: 'logging_in' }
    try {
      const version = await runCodex(['--version'], this.codexHome)
      if (version.code !== 0) return { state: 'error', detail: version.stderr.trim() || 'codex --version failed' }
      const v = version.stdout.trim()
      const login = await runCodex(['login', 'status'], this.codexHome)
      const detail = (login.stdout + login.stderr).trim()
      if (login.code !== 0) return { state: 'signed_out', version: v }
      const mode = parseAuthMode(detail)
      if (mode !== 'chatgpt') return { state: 'rejected', version: v, mode, detail }
      return { state: 'signed_in', version: v }
    } catch (e) {
      return { state: 'error', detail: e instanceof Error ? e.message : String(e) }
    }
  }

  /** True only for a ChatGPT login made through this app. Checked before every chat turn. */
  async canUse(): Promise<boolean> {
    return (await this.status()).state === 'signed_in'
  }

  /** Runs `codex login` (browser flow) and resolves with the resulting status when it ends. */
  login(onUrl: (url: string) => void): Promise<AuthStatus> {
    if (this.loginProcess) return Promise.resolve({ state: 'logging_in' })
    const child = spawnCodex(['login'], this.codexHome)
    this.loginProcess = child
    let urlSent = false
    const watch = (chunk: Buffer) => {
      if (urlSent) return
      const url = extractLoginUrl(chunk.toString())
      if (url) {
        urlSent = true
        onUrl(url)
      }
    }
    child.stdout?.on('data', watch)
    child.stderr?.on('data', watch)
    const timer = setTimeout(() => child.kill('SIGTERM'), LOGIN_TIMEOUT_MS)

    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        this.loginProcess = null
        void this.status().then(resolve)
      }
      child.once('exit', finish)
      child.once('error', finish)
    })
  }

  cancelLogin(): void {
    this.loginProcess?.kill('SIGTERM')
  }

  async logout(): Promise<AuthStatus> {
    this.cancelLogin()
    await runCodex(['logout'], this.codexHome)
    return this.status()
  }
}
