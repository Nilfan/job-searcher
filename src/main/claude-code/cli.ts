import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

/**
 * Plan 8.2, technical check: the user's own installed, unmodified Claude Code CLI, used through its documented
 * commands only (`--version`, `auth status`, `-p`). The app never reads, copies or stores its credentials, and never
 * signs in for the user. Whether a product may ship this integration is NOT settled here (see docs/AI-PROVIDERS.md);
 * this module only finds out what works technically.
 */

/** Settings that make the CLI use an API key or a cloud provider instead of the subscription sign-in. */
export const AUTH_OVERRIDE_VARS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS'
] as const

/** Names (never values) of the override settings present in an environment. */
export function authOverrides(env: NodeJS.ProcessEnv): string[] {
  return AUTH_OVERRIDE_VARS.filter((v) => (env[v] ?? '') !== '')
}

/**
 * The environment for a CLI run: the app's own, without the overrides, so an API key or a cloud provider can never
 * silently replace the subscription sign-in.
 */
export function subscriptionEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env }
  for (const v of AUTH_OVERRIDE_VARS) delete out[v]
  return out
}

export interface ClaudeBinary {
  path: string
  /** Where it was found, for the report. */
  source: 'override' | 'path' | 'standalone' | 'desktop-app' | 'editor-extension'
}

const isFile = (p: string) => {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** Numeric version order ("2.1.334" > "2.1.40"); folders that are not versions sort last. */
const versionKey = (name: string) =>
  (/(\d+)\.(\d+)\.(\d+)/.exec(name)?.slice(1).map(Number) ?? [-1, -1, -1]) as [number, number, number]
function newestFirst(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const x = versionKey(a)
    const y = versionKey(b)
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
  })
}
const list = (dir: string) => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/**
 * Every Claude Code executable the app can see, best first. A GUI app on macOS does not get the shell's PATH, so the
 * documented install places are searched too: the standalone installer, Homebrew, the copy the Claude desktop app
 * keeps (a versioned folder that changes with updates), and the copy bundled with the VS Code / Cursor extension.
 * `CLAUDE_CODE_PATH` (an explicit choice) comes first.
 */
export function findClaudeBinaries(env: NodeJS.ProcessEnv = process.env, home = homedir()): ClaudeBinary[] {
  const found: ClaudeBinary[] = []
  const add = (path: string, source: ClaudeBinary['source']) => {
    if (isFile(path) && !found.some((f) => f.path === path)) found.push({ path, source })
  }
  if (env.CLAUDE_CODE_PATH) add(env.CLAUDE_CODE_PATH, 'override')
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) add(join(dir, 'claude'), 'path')
  for (const p of [
    join(home, '.local/bin/claude'),
    join(home, '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude'
  ])
    add(p, 'standalone')
  // Claude desktop app (macOS): <version>/<build>/claude.app/Contents/MacOS/claude.
  const desktop = join(home, 'Library/Application Support/Claude/claude-code')
  for (const version of newestFirst(list(desktop)))
    for (const build of list(join(desktop, version)))
      add(join(desktop, version, build, 'claude.app/Contents/MacOS/claude'), 'desktop-app')
  // Editor extensions: anthropic.claude-code-<version>-<platform>/resources/native-binary/claude.
  for (const root of [join(home, '.vscode/extensions'), join(home, '.cursor/extensions')]) {
    const exts = list(root).filter((n) => n.startsWith('anthropic.claude-code-'))
    for (const ext of newestFirst(exts)) add(join(root, ext, 'resources/native-binary/claude'), 'editor-extension')
  }
  return found
}

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

function run(path: string, args: string[], options: { env: NodeJS.ProcessEnv; cwd?: string; timeoutMs: number }) {
  return new Promise<RunResult>((resolve) => {
    const child = execFile(
      path,
      args,
      { env: options.env, cwd: options.cwd, timeout: options.timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const e = error as (NodeJS.ErrnoException & { code?: number | string; killed?: boolean }) | null
        resolve({
          code: e ? (typeof e.code === 'number' ? e.code : null) : 0,
          stdout: String(stdout),
          stderr: String(stderr),
          timedOut: Boolean(e?.killed)
        })
      }
    )
    // Nothing is piped in: without this the CLI waits about 3 s for stdin before `-p` starts.
    child.stdin?.end()
  })
}

export async function claudeVersion(path: string, env = process.env): Promise<string | null> {
  const r = await run(path, ['--version'], { env: subscriptionEnv(env), timeoutMs: 15_000 })
  return r.code === 0 ? (/\d+\.\d+\.\d+/.exec(r.stdout)?.[0] ?? null) : null
}

/** The fields of `claude auth status` the app may show. Identity, organization and token details are dropped. */
export interface ClaudeAuthStatus {
  loggedIn: boolean
  authMethod: string | null
  apiProvider: string | null
  subscriptionType: string | null
}

/** Picks the safe fields from `claude auth status` JSON; null when the output is not that JSON. */
export function parseAuthStatus(text: string): ClaudeAuthStatus | null {
  let d: Record<string, unknown>
  try {
    d = JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
  if (!d || typeof d !== 'object' || typeof d.loggedIn !== 'boolean') return null
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  return {
    loggedIn: d.loggedIn,
    authMethod: str(d.authMethod),
    apiProvider: str(d.apiProvider),
    subscriptionType: str(d.subscriptionType)
  }
}

/** The sign-in is the user's claude.ai subscription, not an API key or a cloud provider. */
export const usesSubscription = (s: ClaudeAuthStatus | null) =>
  Boolean(s?.loggedIn && s.authMethod === 'claude.ai' && (s.apiProvider ?? 'firstParty') === 'firstParty')

/** `claude auth status`: no model request, no plan usage. */
export async function claudeAuthStatus(path: string, env = process.env): Promise<ClaudeAuthStatus | null> {
  const r = await run(path, ['auth', 'status'], { env: subscriptionEnv(env), timeoutMs: 15_000 })
  return parseAuthStatus(r.stdout)
}

/** What one `-p` call returned, without session ids or anything else that identifies the account. */
export interface ClaudePrintResult {
  ok: boolean
  exitCode: number | null
  timedOut: boolean
  /** The final text, or null when the output was not the documented JSON. */
  text: string | null
  subtype: string | null
  isError: boolean | null
  durationMs: number | null
  numTurns: number | null
  /** The CLI's own estimate in USD. It is not proof of API billing (it is shown for subscription use too). */
  costEstimateUsd: number | null
  usage: { input: number | null; output: number | null } | null
  /** The structured answer when a JSON Schema was given. */
  structured: unknown
  stderr: string
}

export function parsePrintOutput(text: string): Omit<ClaudePrintResult, 'ok' | 'exitCode' | 'timedOut' | 'stderr'> {
  const empty = {
    text: null,
    subtype: null,
    isError: null,
    durationMs: null,
    numTurns: null,
    costEstimateUsd: null,
    usage: null,
    structured: undefined
  }
  let d: Record<string, unknown>
  try {
    d = JSON.parse(text.trim()) as Record<string, unknown>
  } catch {
    return empty
  }
  if (!d || typeof d !== 'object' || d.type !== 'result') return empty
  const num = (v: unknown) => (typeof v === 'number' ? v : null)
  const u = d.usage && typeof d.usage === 'object' ? (d.usage as Record<string, unknown>) : null
  return {
    text: typeof d.result === 'string' ? d.result : null,
    subtype: typeof d.subtype === 'string' ? d.subtype : null,
    isError: typeof d.is_error === 'boolean' ? d.is_error : null,
    durationMs: num(d.duration_ms),
    numTurns: num(d.num_turns),
    costEstimateUsd: num(d.total_cost_usd),
    usage: u ? { input: num(u.input_tokens), output: num(u.output_tokens) } : null,
    structured: d.structured_output
  }
}

/**
 * The arguments of an offline print call: no built-in tools, no MCP servers, no saved session. `--bare` is NOT used:
 * it skips the subscription sign-in.
 */
export function offlinePrintArgs(prompt: string, options: { model?: string | null; jsonSchema?: object } = {}) {
  return [
    '-p',
    prompt,
    '--tools',
    '',
    '--disallowedTools',
    'mcp__*',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--output-format',
    'json',
    ...(options.model ? ['--model', options.model] : []),
    ...(options.jsonSchema ? ['--json-schema', JSON.stringify(options.jsonSchema)] : [])
  ]
}

/**
 * One headless request through the user's CLI and subscription, in an empty temporary folder (no project files, no
 * project settings), with the auth overrides removed. THIS SPENDS PLAN USAGE: run it only on the user's request.
 */
export async function claudePrintOffline(
  path: string,
  prompt: string,
  options: { model?: string | null; jsonSchema?: object; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<ClaudePrintResult> {
  const cwd = mkdtempSync(join(tmpdir(), 'job-searcher-claude-'))
  try {
    const r = await run(path, offlinePrintArgs(prompt, options), {
      env: subscriptionEnv(options.env ?? process.env),
      cwd,
      timeoutMs: options.timeoutMs ?? 120_000
    })
    const parsed = parsePrintOutput(r.stdout)
    return {
      ...parsed,
      ok: r.code === 0 && parsed.isError === false,
      exitCode: r.code,
      timedOut: r.timedOut,
      stderr: r.stderr.slice(0, 2000)
    }
  } finally {
    if (existsSync(cwd)) rmSync(cwd, { recursive: true, force: true })
  }
}
