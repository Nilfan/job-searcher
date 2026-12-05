import { spawn, type ChildProcess } from 'node:child_process'
import type { ClaudeStatus, ModelInfo } from '../../shared/types'
import {
  claudeAuthStatus,
  claudeVersion,
  findClaudeBinaries,
  subscriptionEnv,
  usesSubscription,
  type ClaudeBinary
} from './cli'

const LOGIN_TIMEOUT_MS = 10 * 60_000

const EFFORTS = [
  { effort: 'low', description: 'Fastest, least thinking' },
  { effort: 'medium', description: 'Balanced' },
  { effort: 'high', description: 'More thinking for harder questions' },
  { effort: 'xhigh', description: 'Deep thinking' },
  { effort: 'max', description: 'Most thinking; slowest and uses the most of the plan' }
]

/**
 * Plan 8.2: the models the Claude Code CLI accepts by alias (`--model`, see `claude --help`); an alias always means the
 * newest model of that family, so no version is claimed here. Which ones the user's plan allows is decided by
 * Anthropic: an unavailable one fails with the CLI's own error. Levels are those of `--effort`.
 */
export const CLAUDE_MODELS: ModelInfo[] = [
  { slug: 'sonnet', displayName: 'Sonnet', description: 'Newest Sonnet: fast and capable for everyday work.' },
  { slug: 'opus', displayName: 'Opus', description: 'Newest Opus: for complex reasoning.' },
  { slug: 'haiku', displayName: 'Haiku', description: 'Newest Haiku: the fastest and lightest.' },
  { slug: 'fable', displayName: 'Fable', description: 'Most capable; may not be available on every plan.' }
].map((m) => ({ ...m, defaultEffort: null, efforts: EFFORTS }))

/** Turns the CLI's answers into the status the app shows. Pure, for tests. */
export function claudeStatusFrom(
  binary: ClaudeBinary | undefined,
  version: string | null,
  auth: Awaited<ReturnType<typeof claudeAuthStatus>>
): ClaudeStatus {
  if (!binary) return { state: 'not_found' }
  const base = { version, source: binary.source }
  if (!auth) return { state: 'error', detail: 'claude auth status did not return the documented JSON' }
  if (!auth.loggedIn) return { state: 'signed_out', ...base }
  if (!usesSubscription(auth))
    return { state: 'rejected', ...base, authMethod: auth.authMethod, apiProvider: auth.apiProvider }
  return { state: 'signed_in', ...base, subscription: auth.subscriptionType }
}

/**
 * The user's Claude Code and its sign-in, checked with `--version` and `auth status` only (no model request, no plan
 * usage). The last result is kept; `refresh` checks again. The path found is what the app runs. Plan 8.2: the user may
 * disconnect Claude from this app (their Claude Code sign-in is not touched), and may start the official browser
 * sign-in (`claude auth login`) from the app; the app never sees credentials.
 */
export class ClaudeAccount {
  private last: { status: ClaudeStatus; path: string | null } | null = null
  private inFlight: Promise<ClaudeStatus> | null = null
  private loginProcess: ChildProcess | null = null

  constructor(
    private readonly options: {
      env?: () => NodeJS.ProcessEnv
      /** false = disconnected from this app. */
      connected?: () => boolean
      setConnected?: (connected: boolean) => void
    } = {}
  ) {}

  private env(): NodeJS.ProcessEnv {
    return this.options.env?.() ?? process.env
  }

  async status(refresh = false): Promise<ClaudeStatus> {
    if (this.loginProcess) return { state: 'logging_in' }
    if (this.options.connected && !this.options.connected()) return { state: 'disconnected' }
    if (this.last && !refresh) return this.last.status
    this.inFlight ??= this.check().finally(() => (this.inFlight = null))
    return this.inFlight
  }

  private async check(): Promise<ClaudeStatus> {
    try {
      const env = this.env()
      const binary = findClaudeBinaries(env)[0]
      const status = binary
        ? claudeStatusFrom(binary, await claudeVersion(binary.path, env), await claudeAuthStatus(binary.path, env))
        : claudeStatusFrom(undefined, null, null)
      this.last = { status, path: binary?.path ?? null }
      return status
    } catch (e) {
      const status: ClaudeStatus = { state: 'error', detail: e instanceof Error ? e.message : String(e) }
      this.last = { status, path: null }
      return status
    }
  }

  /** The executable to run, only when connected and signed in with a claude.ai subscription. Checked before each use. */
  async usablePath(): Promise<string | null> {
    const status = await this.status(true)
    return status.state === 'signed_in' ? (this.last?.path ?? null) : null
  }

  /** Stops or resumes this app's use of Claude. The user's Claude Code sign-in stays as it is. */
  async setConnected(connected: boolean): Promise<ClaudeStatus> {
    this.options.setConnected?.(connected)
    return this.status(true)
  }

  /**
   * The official browser sign-in, `claude auth login`, started by the user's click. A sign-in page URL printed by the
   * CLI is passed on (the CLI may also open the browser itself). Ends after 10 minutes at most, or on cancel.
   */
  async login(onUrl: (url: string) => void): Promise<ClaudeStatus> {
    if (this.loginProcess) return { state: 'logging_in' }
    const binary = findClaudeBinaries(this.env())[0]
    if (!binary) return { state: 'not_found' }
    await new Promise<void>((resolve) => {
      const child = spawn(binary.path, ['auth', 'login'], {
        env: subscriptionEnv(this.env()),
        stdio: ['pipe', 'pipe', 'pipe']
      })
      this.loginProcess = child
      let sent = false
      const watch = (chunk: Buffer) => {
        const url = sent ? null : /https:\/\/[^\s"'<>]+/.exec(chunk.toString())?.[0]
        if (url) {
          sent = true
          onUrl(url)
        }
      }
      child.stdout.on('data', watch)
      child.stderr.on('data', watch)
      const timer = setTimeout(() => child.kill('SIGTERM'), LOGIN_TIMEOUT_MS)
      const done = () => {
        clearTimeout(timer)
        this.loginProcess = null
        resolve()
      }
      child.on('error', done)
      child.on('close', done)
    })
    return this.status(true)
  }

  cancelLogin(): void {
    this.loginProcess?.kill('SIGTERM')
  }
}
