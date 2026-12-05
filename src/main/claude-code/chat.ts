import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { errorMessage } from '../../shared/errors'
import type { ChatEvent, ChatSettings } from '../../shared/types'
import type { AiGate } from '../ai-gate'
import { classifyError } from '../codex-chat'
import { subscriptionEnv } from './cli'

/**
 * Folds the CLI's `stream-json` lines (with `--include-partial-messages`) into the chat events the page already
 * shows: the growing text of each answer block, web searches, then usage or an error. Session ids and anything else
 * that identifies the account are dropped.
 */
export class ClaudeStreamReader {
  private messageId = 'm'
  private readonly texts = new Map<string, string>()
  /** Messages whose text came through partial chunks: their full copy is not shown again. */
  private readonly streamed = new Set<string>()
  private readonly searches = new Set<string>()
  finished = false
  /** The latest `rate_limit_info` of this answer (Claude's subscription limits), if the CLI sent one. */
  rateLimit: unknown = undefined

  /** One line of output → zero or more chat events. Lines that are not JSON are ignored. */
  read(line: string): ChatEvent[] {
    let d: Record<string, unknown>
    try {
      d = JSON.parse(line) as Record<string, unknown>
    } catch {
      return []
    }
    const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
    if (d.type === 'stream_event') {
      const e = obj(d.event)
      if (e.type === 'message_start') this.messageId = String(obj(e.message).id ?? this.messageId)
      if (e.type === 'content_block_delta') {
        const delta = obj(e.delta)
        if (delta.type !== 'text_delta' || typeof delta.text !== 'string') return []
        const id = `${this.messageId}:${String(e.index ?? 0)}`
        const text = (this.texts.get(id) ?? '') + delta.text
        this.texts.set(id, text)
        this.streamed.add(this.messageId)
        return [{ type: 'text', itemId: id, text }]
      }
      return []
    }
    if (d.type === 'assistant') {
      const message = obj(d.message)
      const id = String(message.id ?? this.messageId)
      const content = Array.isArray(message.content) ? message.content : []
      const out: ChatEvent[] = []
      content.forEach((raw, i) => {
        const block = obj(raw)
        if (block.type === 'tool_use' && block.name === 'WebSearch') {
          const key = String(block.id ?? `${id}:s${i}`)
          if (this.searches.has(key)) return
          this.searches.add(key)
          const query = obj(block.input).query
          out.push({ type: 'web_search', itemId: key, query: typeof query === 'string' ? query : '' })
        } else if (block.type === 'text' && typeof block.text === 'string' && !this.streamed.has(id))
          out.push({ type: 'text', itemId: `${id}:a${i}`, text: block.text })
      })
      return out
    }
    if (d.type === 'rate_limit_event') {
      this.rateLimit = d.rate_limit_info
      return []
    }
    if (d.type === 'result') {
      this.finished = true
      if (d.is_error === true || (typeof d.subtype === 'string' && d.subtype !== 'success')) {
        const message = typeof d.result === 'string' && d.result ? d.result : String(d.subtype ?? 'error')
        return [{ type: 'error', kind: classifyError(message), message }]
      }
      const u = obj(d.usage)
      const n = (v: unknown) => (typeof v === 'number' ? v : 0)
      return [
        {
          type: 'done',
          usage: {
            input: n(u.input_tokens) + n(u.cache_creation_input_tokens),
            cachedInput: n(u.cache_read_input_tokens),
            output: n(u.output_tokens),
            // The CLI does not report thinking tokens apart from the output.
            reasoning: 0
          }
        }
      ]
    }
    return []
  }
}

/** Arguments of one chat turn. The prompt goes in through stdin, so text starting with "-" is never an option. */
export function claudeChatArgs(options: { sessionId: string; resume: boolean; settings: ChatSettings }): string[] {
  const { settings } = options
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    // Like the ChatGPT test chat: web search and reading pages only. No files, commands or MCP servers.
    '--tools',
    'WebSearch,WebFetch',
    '--allowedTools',
    'WebSearch,WebFetch',
    '--permission-mode',
    'dontAsk',
    '--disallowedTools',
    'mcp__*',
    '--strict-mcp-config',
    ...(settings.model ? ['--model', settings.model] : []),
    ...(settings.reasoningEffort ? ['--effort', settings.reasoningEffort] : []),
    ...(options.resume ? ['--resume', options.sessionId] : ['--session-id', options.sessionId])
  ]
}

export interface ClaudeChatDeps {
  /** The CLI to run, or null when Claude is not usable (not found, signed out, not a subscription sign-in). */
  binary: () => Promise<string | null>
  settings: () => ChatSettings
  /** An empty folder of the app's own: the CLI keeps the conversation for this folder. */
  workDir: string
  gate?: AiGate
  env?: () => NodeJS.ProcessEnv
  /** Claude's limits as reported with an answer (see limits.ts). */
  onRateLimit?: (info: unknown) => void
}

/**
 * The test chat through the user's Claude Code and their claude.ai subscription (plan 8.2, technical part). One
 * conversation: the first turn starts a session with a new id, later turns resume it. The model and effort are read
 * at each turn; `reset` starts a new conversation. Never an API key: the override variables are removed.
 */
export class ClaudeChat {
  private sessionId: string | null = null
  private child: ChildProcess | null = null
  private aborted = false

  constructor(private readonly deps: ClaudeChatDeps) {}

  get busy(): boolean {
    return this.child !== null
  }

  /** Stops the CLI and whatever it started (it runs in its own process group), so the answer ends at once. */
  abort(): void {
    const child = this.child
    if (!child) return
    this.aborted = true
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
      else child.kill('SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
  }

  reset(): void {
    this.abort()
    this.sessionId = null
  }

  async send(text: string, emit: (event: ChatEvent) => void): Promise<void> {
    if (this.busy) {
      emit({ type: 'error', kind: 'busy', message: errorMessage('chatBusy') })
      return
    }
    let release: () => void
    try {
      release = this.deps.gate?.claim('chat') ?? (() => {})
    } catch {
      emit({ type: 'error', kind: 'busy', message: errorMessage('aiBusy') })
      return
    }
    try {
      const path = await this.deps.binary()
      if (!path) {
        emit({ type: 'error', kind: 'not_logged_in', message: errorMessage('claudeUnavailable') })
        return
      }
      mkdirSync(this.deps.workDir, { recursive: true })
      const resume = this.sessionId !== null
      const sessionId = this.sessionId ?? randomUUID()
      const args = claudeChatArgs({ sessionId, resume, settings: this.deps.settings() })
      await this.run(path, args, text, emit)
      // The conversation exists once the CLI accepted the first turn; a failed first turn starts over next time.
      if (!resume && !this.aborted) this.sessionId = sessionId
    } finally {
      this.child = null
      this.aborted = false
      release()
    }
  }

  private run(path: string, args: string[], text: string, emit: (event: ChatEvent) => void): Promise<void> {
    return new Promise((resolve) => {
      const reader = new ClaudeStreamReader()
      let failed = false
      const out = (events: ChatEvent[]) => {
        for (const e of events) {
          if (e.type === 'error') failed = true
          emit(e)
        }
      }
      const child = spawn(path, args, {
        cwd: this.deps.workDir,
        env: subscriptionEnv(this.deps.env?.() ?? process.env),
        stdio: ['pipe', 'pipe', 'pipe'],
        // Its own process group, so Stop can end helper processes too (see `abort`).
        detached: process.platform !== 'win32'
      })
      this.child = child
      let buffer = ''
      let stderr = ''
      child.stdout.on('data', (chunk: Buffer) => {
        buffer += chunk.toString()
        let nl: number
        while ((nl = buffer.indexOf('\n')) >= 0) {
          out(reader.read(buffer.slice(0, nl)))
          buffer = buffer.slice(nl + 1)
        }
      })
      child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4000)))
      child.on('error', (e) => {
        out([{ type: 'error', kind: classifyError(e.message), message: e.message }])
      })
      child.on('close', (code) => {
        if (buffer.trim()) out(reader.read(buffer))
        if (reader.rateLimit !== undefined) this.deps.onRateLimit?.(reader.rateLimit)
        if (this.aborted) emit({ type: 'error', kind: 'aborted', message: errorMessage('chatStopped') })
        else if (!reader.finished && !failed) {
          const message = stderr.trim() || `claude exited with code ${code}`
          emit({ type: 'error', kind: classifyError(message), message })
        }
        resolve()
      })
      child.stdin.end(text)
    })
  }
}
