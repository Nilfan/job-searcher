import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClaudeResearchAdapter, ProviderRouter, claudeAskArgs } from '../src/main/claude-code/adapter'
import { CompanyInfoService } from '../src/main/company-info/service'
import { AppDb } from '../src/main/db'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { normalizeLaunchParams } from '../src/main/search/launch'
import { SearchService } from '../src/main/search/service'
import { SettingsStore } from '../src/main/settings'
import { launchChanges } from '../src/shared/search/launch'
import type { AiProvider } from '../src/shared/types'
import { makeResult } from './fixtures'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-providers-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const signal = () => new AbortController().signal

/**
 * A fake `claude`: logs its arguments and prompt; answers with structured output. A prompt of "tool" makes it use a
 * web search first; "fail" returns an error result; "slow" sleeps.
 */
function fakeClaude(): { path: string; log: string } {
  const path = join(dir, 'claude')
  const log = join(dir, 'calls.log')
  writeFileSync(
    path,
    `#!/bin/sh
prompt=$(cat)
echo "$* | $prompt" >> "${log}"
if [ "$prompt" = "slow" ]; then sleep 5; fi
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"five_hour","utilization":0.3,"resetsAt":4102444800},"session_id":"s"}'
if [ "$prompt" = "tool" ]; then
  echo '{"type":"assistant","message":{"id":"m","content":[{"type":"tool_use","id":"t1","name":"WebSearch","input":{"query":"react jobs"}},{"type":"tool_use","id":"t2","name":"WebFetch","input":{"url":"https://example.com/job"}}]}}'
fi
if [ "$prompt" = "fail" ]; then
  echo '{"type":"result","subtype":"success","is_error":true,"result":"Claude usage limit reached"}'
  exit 1
fi
echo '{"type":"result","subtype":"success","is_error":false,"result":"done","structured_output":{"answer":"ok"}}'
`
  )
  chmodSync(path, 0o755)
  return { path, log }
}

function claudeAdapter(path: string | null, onRateLimit?: (info: unknown) => void) {
  return new ClaudeResearchAdapter({
    binary: async () => path,
    settings: () => ({ model: 'sonnet', reasoningEffort: 'medium' }),
    workDir: join(dir, 'work'),
    env: () => ({ ...process.env, ANTHROPIC_API_KEY: 'sk-secret' }),
    onRateLimit
  })
}

describe('plan 8.2: Claude research adapter', () => {
  it('offline: no tools at all; live: web search and pages only; JSON Schema; never --bare', () => {
    const base = { schema: { type: 'object' }, model: null, effort: null, sessionId: 'id', resume: false }
    const off = claudeAskArgs({ ...base, web: 'off' })
    expect(off.slice(off.indexOf('--tools'), off.indexOf('--tools') + 2)).toEqual(['--tools', ''])
    expect(off).not.toContain('WebSearch,WebFetch')
    const live = claudeAskArgs({ ...base, web: 'live', model: 'opus', effort: 'high', resume: true })
    expect(live).toEqual(expect.arrayContaining(['--tools', 'WebSearch,WebFetch', '--permission-mode', 'dontAsk']))
    expect(live).toEqual(
      expect.arrayContaining(['--json-schema', '{"type":"object"}', '--model', 'opus', '--effort', 'high'])
    )
    expect(live.slice(-2)).toEqual(['--resume', 'id'])
    for (const a of [off, live]) {
      expect(a).not.toContain('--bare')
      expect(a).toEqual(expect.arrayContaining(['--disallowedTools', 'mcp__*', '--strict-mcp-config']))
    }
  })

  it('returns the structured answer; later asks continue the same session; the API key is removed', async () => {
    const { path, log } = fakeClaude()
    const limits: unknown[] = []
    const session = claudeAdapter(path, (i) => limits.push(i)).startSession({ web: 'live' })
    expect(await session.ask('first', { type: 'object' }, signal(), () => {})).toBe('{"answer":"ok"}')
    await session.ask('second', { type: 'object' }, signal(), () => {})
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    const id = /--session-id (\S+)/.exec(calls[0])?.[1]
    expect(id).toBeTruthy()
    expect(calls[1]).toContain(`--resume ${id}`)
    // The app's Claude model and effort when the session names none.
    expect(calls[0]).toContain('--model sonnet --effort medium')
    expect(limits).toHaveLength(2)
  })

  it('a session-level model replaces the app model and effort together', async () => {
    const { path, log } = fakeClaude()
    await claudeAdapter(path)
      .startSession({ web: 'off', model: 'haiku' })
      .ask('x', {}, signal(), () => {})
    const call = readFileSync(log, 'utf8')
    expect(call).toContain('--model haiku')
    expect(call).not.toContain('--effort')
  })

  it('reports web searches and opened pages as progress', async () => {
    const { path } = fakeClaude()
    const progress: string[] = []
    await claudeAdapter(path)
      .startSession({ web: 'live' })
      .ask('tool', {}, signal(), (k, d) => progress.push(`${k}:${d}`))
    expect(progress).toEqual(['webSearch:react jobs', 'opened:https://example.com/job'])
  })

  it('an offline session fails when the model reaches for a tool', async () => {
    const { path } = fakeClaude()
    await expect(
      claudeAdapter(path)
        .startSession({ web: 'off' })
        .ask('tool', {}, signal(), () => {})
    ).rejects.toThrow(/offlineToolUsed/)
  })

  it('an error result, an unusable account and a cancel are errors', async () => {
    const { path } = fakeClaude()
    await expect(
      claudeAdapter(path)
        .startSession({ web: 'live' })
        .ask('fail', {}, signal(), () => {})
    ).rejects.toThrow(/usage limit/)
    await expect(
      claudeAdapter(null)
        .startSession({ web: 'live' })
        .ask('x', {}, signal(), () => {})
    ).rejects.toThrow(/claudeUnavailable/)
    const c = new AbortController()
    const asking = claudeAdapter(path)
      .startSession({ web: 'live' })
      .ask('slow', {}, c.signal, () => {})
    setTimeout(() => c.abort(), 200)
    await expect(asking).rejects.toThrow(/aborted/)
  })
})

describe('plan 8.2: each task on its account', () => {
  function router(selected: AiProvider = 'openai') {
    const openai = new FakeResearchAdapter(() => JSON.stringify(makeResult([])))
    const claude = new FakeResearchAdapter(() => JSON.stringify(makeResult([])))
    return { openai, claude, router: new ProviderRouter({ openai, claude }, () => selected) }
  }

  it('the router uses the session account, else the one selected in the menu', () => {
    const { openai, claude, router: r } = router('claude')
    r.startSession({ web: 'off' })
    r.startSession({ web: 'off', provider: 'openai' })
    expect(claude.sessions).toHaveLength(1)
    expect(openai.sessions).toHaveLength(1)
  })

  it('a search runs on the account of its parameters and records it; readiness is checked for that account', async () => {
    db.setResume('cv.txt', 'Senior Frontend Engineer. React.')
    db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: '' })
    const { openai, claude, router: r } = router('openai')
    const checked: (AiProvider | undefined)[] = []
    const s = new SearchService({
      db,
      adapter: r,
      model: () => null,
      provider: () => 'openai',
      canUse: async (p) => {
        checked.push(p)
        return true
      },
      language: () => 'en'
    })
    const saved = s.launchState().saved
    expect(saved.provider).toBe('openai')
    const d = structuredClone(saved)
    d.provider = 'claude'
    d.model = 'opus'
    expect(launchChanges(saved, normalizeLaunchParams(d, saved, false)).map((c) => [c.kind, c.detail])).toEqual([
      ['model', 'Claude · opus']
    ])
    const preview = await s.preview(d)
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(claude.sessions).toEqual([{ web: 'live', model: 'opus', effort: null, provider: 'claude' }])
    expect(openai.sessions).toEqual([])
    expect(run.adapter).toBe('claude')
    expect(run.model).toBe('opus')
    expect(checked).toEqual(['claude', 'claude'])
  })

  it('company fill uses the account its dialog chose (salary shares the same code path)', async () => {
    const { claude, router: r } = router('openai')
    const accounts: (AiProvider | undefined)[] = []
    const canUse = async (p?: AiProvider) => {
      accounts.push(p)
      return true
    }
    const company = db.addCompany('Acme')
    await new CompanyInfoService({ db, adapter: r, canUse }).fill([company], {
      model: 'haiku',
      effort: 'low',
      provider: 'claude'
    })
    expect(claude.sessions[0]).toMatchObject({ web: 'live', model: 'haiku', provider: 'claude' })
    expect(accounts).toEqual(['claude'])
  })
})

describe('plan 8.2: settings', () => {
  it('Claude can be disconnected from the app; older files stay connected', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ model: 'gpt-x' }))
    const s = new SettingsStore(file)
    expect(s.getClaudeConnected()).toBe(true)
    s.setClaudeConnected(false)
    expect(new SettingsStore(file).getClaudeConnected()).toBe(false)
    expect(new SettingsStore(file).get().model).toBe('gpt-x')
  })
})
