import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { appError } from '../../shared/errors'
import type { AiProvider, ChatSettings } from '../../shared/types'
import type { ResearchAdapter, ResearchSession, SessionOptions } from '../search/adapters'
import { subscriptionEnv } from './cli'

/** Tools that reach outside data: never allowed in an offline session. */
const WEB_TOOLS = 'WebSearch,WebFetch'

/**
 * The arguments of one ask. Offline ("off"): no built-in tools at all; live: web search and reading pages only. Never
 * files, commands or MCP servers, never `--bare` (it skips the subscription sign-in). The answer follows the JSON
 * Schema (`--json-schema`). The first ask starts a session, later asks (batches, repairs) resume it.
 */
export function claudeAskArgs(options: {
  web: SessionOptions['web']
  schema: Record<string, unknown>
  model: string | null
  effort: string | null
  sessionId: string
  resume: boolean
}): string[] {
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    ...(options.web === 'live'
      ? ['--tools', WEB_TOOLS, '--allowedTools', WEB_TOOLS, '--permission-mode', 'dontAsk']
      : ['--tools', '']),
    '--disallowedTools',
    'mcp__*',
    '--strict-mcp-config',
    '--json-schema',
    JSON.stringify(options.schema),
    ...(options.model ? ['--model', options.model] : []),
    ...(options.effort ? ['--effort', options.effort] : []),
    ...(options.resume ? ['--resume', options.sessionId] : ['--session-id', options.sessionId])
  ]
}

export interface ClaudeAdapterDeps {
  /** The CLI to run, or null when Claude is not usable (not found, signed out, not a subscription, disconnected). */
  binary: () => Promise<string | null>
  /** Claude's model and effort chosen in the app (used when the session names none). */
  settings: () => ChatSettings
  workDir: string
  env?: () => NodeJS.ProcessEnv
  /** Claude's limits as reported with an answer. */
  onRateLimit?: (info: unknown) => void
}

/**
 * Research and offline tasks through the user's own Claude Code and claude.ai subscription (plan 8.2), behind the
 * same interface as the Codex adapter: one conversation per session, an answer in the given JSON Schema, progress
 * for web searches and opened pages, cancel through the signal. Offline is enforced twice, like for Codex: no tools
 * are given, and any tool use seen in the stream fails the ask.
 */
export class ClaudeResearchAdapter implements ResearchAdapter {
  readonly name = 'claude'

  constructor(private readonly deps: ClaudeAdapterDeps) {}

  startSession(options: SessionOptions): ResearchSession {
    const deps = this.deps
    const sessionId = randomUUID()
    let started = false
    // A session-level choice replaces the app's model and effort together: an effort belongs to its model.
    const saved = deps.settings()
    const model = options.model ?? saved.model
    const effort = options.model ? (options.effort ?? null) : (options.effort ?? saved.reasoningEffort)
    return {
      async ask(prompt, outputSchema, signal, onProgress) {
        const path = await deps.binary()
        if (!path) throw appError('claudeUnavailable')
        if (signal.aborted) throw new Error('aborted')
        mkdirSync(deps.workDir, { recursive: true })
        const args = claudeAskArgs({
          web: options.web,
          schema: outputSchema,
          model,
          effort,
          sessionId,
          resume: started
        })
        started = true
        return new Promise<string>((resolve, reject) => {
          const child = spawn(path, args, {
            cwd: deps.workDir,
            env: subscriptionEnv(deps.env?.() ?? process.env),
            stdio: ['pipe', 'pipe', 'pipe'],
            detached: process.platform !== 'win32'
          })
          let settled = false
          let buffer = ''
          let stderr = ''
          const stop = () => {
            try {
              if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
              else child.kill('SIGTERM')
            } catch {
              child.kill('SIGTERM')
            }
          }
          const fail = (e: Error) => {
            if (settled) return
            settled = true
            stop()
            reject(e)
          }
          const onAbort = () => fail(new Error('aborted'))
          signal.addEventListener('abort', onAbort, { once: true })
          const line = (text: string) => {
            let d: Record<string, unknown>
            try {
              d = JSON.parse(text) as Record<string, unknown>
            } catch {
              return
            }
            if (d.type === 'rate_limit_event') deps.onRateLimit?.(d.rate_limit_info)
            if (d.type === 'assistant') {
              const content = (d.message as { content?: unknown } | undefined)?.content
              for (const block of Array.isArray(content) ? content : []) {
                const b = block as { type?: string; name?: string; input?: Record<string, unknown> }
                if (b.type !== 'tool_use' && b.type !== 'server_tool_use') continue
                // Second line of defence: an offline task that still reaches for a tool fails instead of using it.
                if (options.web === 'off') return fail(appError('offlineToolUsed', String(b.name)))
                if (b.name === 'WebSearch' && typeof b.input?.query === 'string') onProgress('webSearch', b.input.query)
                else if (b.name === 'WebFetch' && typeof b.input?.url === 'string') onProgress('opened', b.input.url)
              }
            }
            if (d.type === 'result' && !settled) {
              settled = true
              if (d.is_error === true || (typeof d.subtype === 'string' && d.subtype !== 'success')) {
                reject(new Error(typeof d.result === 'string' && d.result ? d.result : String(d.subtype)))
                return
              }
              if (d.structured_output !== undefined && d.structured_output !== null)
                resolve(JSON.stringify(d.structured_output))
              else if (typeof d.result === 'string' && d.result) resolve(d.result)
              else reject(appError('noAnswer'))
            }
          }
          child.stdout.on('data', (chunk: Buffer) => {
            buffer += chunk.toString()
            let nl: number
            while ((nl = buffer.indexOf('\n')) >= 0) {
              line(buffer.slice(0, nl))
              buffer = buffer.slice(nl + 1)
            }
          })
          child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4000)))
          child.on('error', (e) => fail(e))
          child.on('close', (code) => {
            if (buffer.trim()) line(buffer)
            signal.removeEventListener('abort', onAbort)
            if (!settled) {
              settled = true
              reject(new Error(stderr.trim() || `claude exited with code ${code}`))
            }
          })
          child.stdin.end(prompt)
        })
      }
    }
  }
}

/**
 * Plan 8.2: sends each session to the account it belongs to — the one the operation chose (`options.provider`), else
 * the account selected in the menu. A session never changes account once started.
 */
export class ProviderRouter implements ResearchAdapter {
  readonly name = 'router'

  constructor(
    private readonly adapters: Record<AiProvider, ResearchAdapter>,
    private readonly selected: () => AiProvider
  ) {}

  startSession(options: SessionOptions): ResearchSession {
    return this.adapters[options.provider ?? this.selected()].startSession(options)
  }
}
