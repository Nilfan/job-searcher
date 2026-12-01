import type { AiGate } from './ai-gate'
import { Codex, type Thread, type ThreadEvent, type ThreadOptions } from '@openai/codex-sdk'
import { errorMessage } from '../shared/errors'
import type { ChatErrorKind, ChatEvent } from '../shared/types'

export function classifyError(message: string): ChatErrorKind {
  if (/usage limit|rate limit|429|too many requests|quota/i.test(message)) return 'usage_limit'
  if (/not logged in|login|unauthori[sz]ed|401|auth/i.test(message)) return 'not_logged_in'
  if (/network|ENOTFOUND|ECONNRESET|ETIMEDOUT|stream disconnected|connection/i.test(message)) return 'network'
  return 'unknown'
}

/** Maps one Codex SDK event to zero or more chat events for the UI. */
export function mapEvent(event: ThreadEvent): ChatEvent[] {
  switch (event.type) {
    case 'item.started':
    case 'item.updated':
    case 'item.completed': {
      const item = event.item
      if (item.type === 'agent_message') return [{ type: 'text', itemId: item.id, text: item.text }]
      if (item.type === 'web_search') return [{ type: 'web_search', itemId: item.id, query: item.query }]
      if (item.type === 'error') return [{ type: 'error', kind: classifyError(item.message), message: item.message }]
      return []
    }
    case 'turn.completed': {
      const u = event.usage
      return [
        {
          type: 'done',
          usage: {
            input: u.input_tokens,
            cachedInput: u.cached_input_tokens,
            output: u.output_tokens,
            reasoning: u.reasoning_output_tokens
          }
        }
      ]
    }
    case 'turn.failed':
      return [{ type: 'error', kind: classifyError(event.error.message), message: event.error.message }]
    case 'error':
      return [{ type: 'error', kind: classifyError(event.message), message: event.message }]
    default:
      return []
  }
}

/**
 * A single chat conversation backed by the official Codex SDK.
 * Codex uses the credentials saved by `codex login` (ChatGPT plan), never an API key from this app.
 */
export class CodexChat {
  private readonly codex: Codex
  private thread: Thread | null = null
  private controller: AbortController | null = null

  constructor(
    private threadOptions: ThreadOptions,
    codex?: Codex,
    /** One ChatGPT request at a time across the app: a reply waits for nothing and refuses when busy. */
    private readonly gate?: AiGate
  ) {
    this.codex = codex ?? new Codex()
  }

  /** Changes model / reasoning for the next thread. The current thread ends, so the next message starts a new chat. */
  configure(options: Partial<ThreadOptions>): void {
    this.threadOptions = { ...this.threadOptions, ...options }
    this.reset()
  }

  get busy(): boolean {
    return this.controller !== null
  }

  abort(): void {
    this.controller?.abort()
  }

  reset(): void {
    this.abort()
    this.thread = null
  }

  async send(text: string, emit: (event: ChatEvent) => void): Promise<void> {
    if (this.busy) {
      emit({ type: 'error', kind: 'busy', message: errorMessage('chatBusy') })
      return
    }
    let release: () => void
    try {
      release = this.gate?.claim('chat') ?? (() => {})
    } catch {
      emit({ type: 'error', kind: 'busy', message: errorMessage('aiBusy') })
      return
    }
    const controller = new AbortController()
    this.controller = controller
    this.thread ??= this.codex.startThread(this.threadOptions)
    let finished = false
    try {
      const { events } = await this.thread.runStreamed(text, { signal: controller.signal })
      for await (const event of events) {
        if (event.type === 'turn.completed' || event.type === 'turn.failed' || event.type === 'error') finished = true
        for (const chatEvent of mapEvent(event)) emit(chatEvent)
      }
      if (!finished) emit({ type: 'done', usage: null })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      if (controller.signal.aborted) emit({ type: 'error', kind: 'aborted', message: errorMessage('chatStopped') })
      else emit({ type: 'error', kind: classifyError(message), message })
    } finally {
      this.controller = null
      release()
    }
  }
}
