import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { ClaudeChat, ClaudeStreamReader, claudeChatArgs } from '../src/main/claude-code/chat'
import { CLAUDE_MODELS, claudeStatusFrom } from '../src/main/claude-code/status'
import { SettingsStore } from '../src/main/settings'
import type { ChatEvent, ChatSettings } from '../src/shared/types'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-claude-chat-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const line = (v: unknown) => JSON.stringify(v)

describe('plan 8.2: reading the Claude stream', () => {
  it('grows the text from partial chunks, shows web searches once, ends with usage', () => {
    const r = new ClaudeStreamReader()
    const events = [
      line({ type: 'system', subtype: 'init', session_id: 'secret-session' }),
      line({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg1' } } }),
      line({
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } }
      }),
      line({
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } }
      }),
      line({
        type: 'assistant',
        message: {
          id: 'msg1',
          content: [
            { type: 'text', text: 'Hello' },
            { type: 'tool_use', id: 'tu1', name: 'WebSearch', input: { query: 'react jobs berlin' } }
          ]
        }
      }),
      line({
        type: 'assistant',
        message: {
          id: 'msg1',
          content: [{ type: 'tool_use', id: 'tu1', name: 'WebSearch', input: { query: 'react jobs berlin' } }]
        }
      }),
      'not json',
      line({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Hello',
        session_id: 'secret-session',
        usage: { input_tokens: 3, cache_creation_input_tokens: 10, cache_read_input_tokens: 500, output_tokens: 7 }
      })
    ].flatMap((l) => r.read(l))
    expect(events).toEqual([
      { type: 'text', itemId: 'msg1:0', text: 'Hel' },
      { type: 'text', itemId: 'msg1:0', text: 'Hello' },
      { type: 'web_search', itemId: 'tu1', query: 'react jobs berlin' },
      { type: 'done', usage: { input: 13, cachedInput: 500, output: 7, reasoning: 0 } }
    ])
    expect(JSON.stringify(events)).not.toContain('secret-session')
    expect(r.finished).toBe(true)
  })

  it('without partial chunks the full text is shown; an error result is an error', () => {
    const r = new ClaudeStreamReader()
    expect(r.read(line({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Hi' }] } }))).toEqual(
      [{ type: 'text', itemId: 'm2:a0', text: 'Hi' }]
    )
    expect(
      r.read(line({ type: 'result', subtype: 'success', is_error: true, result: 'Claude usage limit reached' }))
    ).toEqual([{ type: 'error', kind: 'usage_limit', message: 'Claude usage limit reached' }])
  })
})

describe('plan 8.2: chat arguments', () => {
  it('web search and pages only, model and effort when chosen, a new session then resume', () => {
    const first = claudeChatArgs({
      sessionId: 'id-1',
      resume: false,
      settings: { model: 'opus', reasoningEffort: 'high' }
    })
    expect(first).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--tools',
      'WebSearch,WebFetch',
      '--allowedTools',
      'WebSearch,WebFetch',
      '--permission-mode',
      'dontAsk',
      '--disallowedTools',
      'mcp__*',
      '--strict-mcp-config',
      '--model',
      'opus',
      '--effort',
      'high',
      '--session-id',
      'id-1'
    ])
    const next = claudeChatArgs({ sessionId: 'id-1', resume: true, settings: { model: null, reasoningEffort: null } })
    expect(next.slice(-2)).toEqual(['--resume', 'id-1'])
    expect(next).not.toContain('--model')
    expect(next).not.toContain('--effort')
    expect(next).not.toContain('--bare')
  })

  it('every Claude model offers the five effort levels of the CLI', () => {
    expect(CLAUDE_MODELS.map((m) => m.slug)).toEqual(['sonnet', 'opus', 'haiku', 'fable'])
    for (const m of CLAUDE_MODELS)
      expect(m.efforts.map((e) => e.effort)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })
})

describe('plan 8.2: Claude status', () => {
  const bin = { path: '/x/claude', source: 'desktop-app' as const }
  const auth = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }
  it('maps the CLI answers', () => {
    expect(claudeStatusFrom(undefined, null, null)).toEqual({ state: 'not_found' })
    expect(claudeStatusFrom(bin, '2.1.335', auth)).toEqual({
      state: 'signed_in',
      version: '2.1.335',
      source: 'desktop-app',
      subscription: 'pro'
    })
    expect(claudeStatusFrom(bin, '2.1.335', { ...auth, loggedIn: false }).state).toBe('signed_out')
    expect(claudeStatusFrom(bin, '2.1.335', { ...auth, authMethod: 'console' })).toMatchObject({
      state: 'rejected',
      authMethod: 'console'
    })
    expect(claudeStatusFrom(bin, null, null).state).toBe('error')
  })
})

describe('plan 8.2: settings', () => {
  it('an older settings file keeps its ChatGPT model and gets ChatGPT as the account', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ model: 'gpt-x', reasoningEffort: 'low', language: 'ru', theme: 'dark' }))
    const s = new SettingsStore(file)
    expect(s.getProvider()).toBe('openai')
    expect(s.get()).toEqual({ model: 'gpt-x', reasoningEffort: 'low' })
    expect(s.getClaude()).toEqual({ model: null, reasoningEffort: null })
    s.setProvider('claude')
    s.setClaude({ model: 'opus', reasoningEffort: 'max' })
    const again = new SettingsStore(file)
    expect(again.getProvider()).toBe('claude')
    expect(again.getClaude()).toEqual({ model: 'opus', reasoningEffort: 'max' })
    expect(again.get()).toEqual({ model: 'gpt-x', reasoningEffort: 'low' })
    expect(again.getLanguage()).toBe('ru')
    expect(JSON.parse(readFileSync(file, 'utf8')).theme).toBe('dark')
  })
})

/** A fake `claude`: logs its arguments, prompt and API key presence; streams an answer, or sleeps for "slow". */
function fakeClaude(): { path: string; log: string } {
  const path = join(dir, 'claude')
  const log = join(dir, 'calls.log')
  writeFileSync(
    path,
    `#!/bin/sh
prompt=$(cat)
echo "$* | prompt=$prompt | key=\${ANTHROPIC_API_KEY:-none}" >> "${log}"
if [ "$prompt" = "slow" ]; then sleep 5; fi
echo '{"type":"stream_event","event":{"type":"message_start","message":{"id":"m"}}}'
echo '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Echo: "}}}'
printf '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"%s"}}}\\n' "$prompt"
echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","usage":{"input_tokens":1,"output_tokens":2}}'
`
  )
  chmodSync(path, 0o755)
  return { path, log }
}

function chat(
  path: string | null,
  settings: ChatSettings = { model: 'sonnet', reasoningEffort: 'low' },
  gate?: AiGate
) {
  return new ClaudeChat({
    binary: async () => path,
    settings: () => settings,
    workDir: join(dir, 'work'),
    gate,
    env: () => ({ ...process.env, ANTHROPIC_API_KEY: 'sk-secret' })
  })
}

describe('plan 8.2: the Claude test chat', () => {
  it('streams the answer, then resumes the same conversation with the prompt on stdin and no API key', async () => {
    const { path, log } = fakeClaude()
    const gate = new AiGate()
    const c = chat(path, { model: 'opus', reasoningEffort: 'max' }, gate)
    const events: ChatEvent[] = []
    await c.send('-hello', (e) => events.push(e))
    await c.send('again', (e) => events.push(e))
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text)).toEqual([
      'Echo: ',
      'Echo: -hello',
      'Echo: ',
      'Echo: again'
    ])
    expect(events.filter((e) => e.type === 'done')).toHaveLength(2)
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    const id = /--session-id (\S+)/.exec(calls[0])?.[1]
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(calls[0]).toContain('--model opus --effort max')
    expect(calls[0]).toContain('prompt=-hello')
    expect(calls[1]).toContain(`--resume ${id}`)
    expect(calls.every((c) => c.endsWith('key=none'))).toBe(true)
    expect(gate.busy).toBe(false)
  })

  it('reset starts a new conversation', async () => {
    const { path, log } = fakeClaude()
    const c = chat(path)
    await c.send('one', () => {})
    c.reset()
    await c.send('two', () => {})
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    expect(calls[1]).toContain('--session-id')
    expect(calls[1]).not.toContain('--resume')
  })

  it('stop ends the answer as stopped', async () => {
    const { path } = fakeClaude()
    const c = chat(path)
    const events: ChatEvent[] = []
    const running = c.send('slow', (e) => events.push(e))
    await new Promise((r) => setTimeout(r, 300))
    c.abort()
    await running
    expect(events.at(-1)).toMatchObject({ type: 'error', kind: 'aborted' })
    expect(c.busy).toBe(false)
  })

  it('not usable (not found or not a subscription sign-in): an error, nothing is run', async () => {
    const events: ChatEvent[] = []
    await chat(null).send('hi', (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', kind: 'not_logged_in', message: 'E:claudeUnavailable' }])
  })

  it('one AI request at a time across the app', async () => {
    const { path } = fakeClaude()
    const gate = new AiGate()
    const release = gate.claim('search')
    const events: ChatEvent[] = []
    await chat(path, undefined, gate).send('hi', (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', kind: 'busy', message: 'E:aiBusy' }])
    release()
  })
})
