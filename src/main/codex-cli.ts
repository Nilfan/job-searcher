import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const requireFromHere = createRequire(import.meta.url)

/** Variables that would switch Codex to paid API billing or another backend. Never passed to Codex. */
const BLOCKED_ENV = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'CODEX_HOME', 'ELECTRON_RUN_AS_NODE']

/**
 * Environment for every Codex process started by the app.
 * CODEX_HOME points to the app's own folder, so a login made elsewhere (~/.codex) is never reused:
 * the user must sign in explicitly through the app.
 */
export function codexEnv(codexHome: string, base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined && !BLOCKED_ENV.includes(key)) env[key] = value
  }
  env.CODEX_HOME = codexHome
  return env
}

/** Codex CLI launcher bundled with @openai/codex-sdk (no global install needed). */
export function codexLauncherPath(): string {
  return join(dirname(requireFromHere.resolve('@openai/codex/package.json')), 'bin', 'codex.js')
}

/** Inside Electron, process.execPath is the Electron binary; ELECTRON_RUN_AS_NODE makes it behave as Node. */
function launcherEnv(codexHome: string): Record<string, string> {
  return { ...codexEnv(codexHome), ELECTRON_RUN_AS_NODE: '1' }
}

export interface CodexRun {
  code: number
  stdout: string
  stderr: string
}

/** Runs a short Codex CLI command with an argument array (never a shell string). */
export function runCodex(args: string[], codexHome: string, timeoutMs = 20_000): Promise<CodexRun> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [codexLauncherPath(), ...args],
      { env: launcherEnv(codexHome), timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, shell: false },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
        resolve({ code, stdout: String(stdout), stderr: String(stderr) })
      }
    )
  })
}

/** Starts a long-running Codex CLI command (used for the interactive browser login). */
export function spawnCodex(args: string[], codexHome: string, options: { stdin?: boolean } = {}): ChildProcess {
  return spawn(process.execPath, [codexLauncherPath(), ...args], {
    env: launcherEnv(codexHome),
    shell: false,
    stdio: [options.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe']
  })
}
