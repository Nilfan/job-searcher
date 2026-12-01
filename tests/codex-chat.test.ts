import { describe, expect, it } from 'vitest'
import type { Codex, ThreadEvent } from '@openai/codex-sdk'
import { classifyError, CodexChat, mapEvent } from '../src/main/codex-chat'
import { parseAuthMode } from '../src/main/auth'
import type { ChatEvent } from '../src/shared/types'

/** Fake Codex: replays scripted events, never spends plan usage. */
function fakeCodex(script: (input: string, signal?: AbortSignal) => AsyncGenerator<ThreadEvent>) {
  let threads = 0
  const codex = {
    startThread: () => {
      threads++
      return {
        runStreamed: async (input: string, opts?: { signal?: AbortSignal }) => ({ events: script(input, opts?.signal) })
      }
    }
  } as unknown as Codex
  return { codex, threads: () => threads }
}

const opts = { skipGitRepoCheck: true, sandboxMode: 'read-only' as const }

describe('mapEvent', () => {
  it('maps agent messages, web searches and usage', () => {
    expect(mapEvent({ type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Ереван' } })).toEqual([
      { type: 'text', itemId: 'a', text: 'Ереван' }
    ])
    expect(mapEvent({ type: 'item.started', item: { id: 's', type: 'web_search', query: 'q' } })).toEqual([
      { type: 'web_search', itemId: 's', query: 'q' }
    ])
    expect(
      mapEvent({
        type: 'turn.completed',
        usage: {
          input_tokens: 1,
          cached_input_tokens: 0,
          cache_write_input_tokens: 0,
          output_tokens: 2,
          reasoning_output_tokens: 3
        }
      })
    ).toEqual([{ type: 'done', usage: { input: 1, cachedInput: 0, output: 2, reasoning: 3 } }])
    expect(mapEvent({ type: 'item.completed', item: { id: 'r', type: 'reasoning', text: 'hidden' } })).toEqual([])
  })
})

describe('classifyError', () => {
  it('recognises common failures', () => {
    expect(classifyError("You've hit your usage limit")).toBe('usage_limit')
    expect(classifyError('401 Unauthorized')).toBe('not_logged_in')
    expect(classifyError('stream disconnected before completion')).toBe('network')
    expect(classifyError('something odd')).toBe('unknown')
  })
})

describe('parseAuthMode', () => {
  it('distinguishes ChatGPT from API key login', () => {
    expect(parseAuthMode('Logged in using ChatGPT')).toBe('chatgpt')
    expect(parseAuthMode('Logged in using an API key - sk-***')).toBe('api_key')
  })
})

describe('CodexChat', () => {
  it('streams text and finishes, reusing one thread across turns', async () => {
    const fake = fakeCodex(async function* (input) {
      yield { type: 'thread.started', thread_id: 't1' }
      yield { type: 'item.completed', item: { id: 'm', type: 'agent_message', text: `echo: ${input}` } }
      yield {
        type: 'turn.completed',
        usage: {
          input_tokens: 1,
          cached_input_tokens: 0,
          cache_write_input_tokens: 0,
          output_tokens: 1,
          reasoning_output_tokens: 0
        }
      }
    })
    const chat = new CodexChat(opts, fake.codex)
    const events: ChatEvent[] = []
    await chat.send('hi', (e) => events.push(e))
    await chat.send('again', (e) => events.push(e))
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text)).toEqual([
      'echo: hi',
      'echo: again'
    ])
    expect(events.filter((e) => e.type === 'done')).toHaveLength(2)
    expect(fake.threads()).toBe(1)
    chat.reset()
    await chat.send('fresh', () => {})
    expect(fake.threads()).toBe(2)
  })

  it('reports turn.failed as a classified error without a done event', async () => {
    const fake = fakeCodex(async function* () {
      yield { type: 'turn.failed', error: { message: 'usage limit reached' } }
    })
    const events: ChatEvent[] = []
    await new CodexChat(opts, fake.codex).send('x', (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', kind: 'usage_limit', message: 'usage limit reached' }])
  })

  it('rejects a second message while busy and supports abort', async () => {
    const fake = fakeCodex(async function* (_input, signal) {
      await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    })
    const chat = new CodexChat(opts, fake.codex)
    const events: ChatEvent[] = []
    const first = chat.send('slow', (e) => events.push(e))
    await chat.send('second', (e) => events.push(e))
    expect(events).toContainEqual({ type: 'error', kind: 'busy', message: expect.any(String) })
    chat.abort()
    await first
    expect(events).toContainEqual({ type: 'error', kind: 'aborted', message: 'E:chatStopped' })
    expect(chat.busy).toBe(false)
  })
})

describe('CodexChat.configure', () => {
  it('starts a new thread with the new model', async () => {
    const started: unknown[] = []
    const codex = {
      startThread: (o: unknown) => {
        started.push(o)
        return { runStreamed: async () => ({ events: (async function* () {})() }) }
      }
    } as unknown as Codex
    const chat = new CodexChat(opts, codex)
    await chat.send('a', () => {})
    chat.configure({ model: 'gpt-6.2-sol', modelReasoningEffort: 'low' })
    await chat.send('b', () => {})
    expect(started).toHaveLength(2)
    expect(started[1]).toMatchObject({ model: 'gpt-6.2-sol', modelReasoningEffort: 'low', sandboxMode: 'read-only' })
  })
})
