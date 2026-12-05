import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  authOverrides,
  claudeAuthStatus,
  claudePrintOffline,
  claudeVersion,
  findClaudeBinaries,
  offlinePrintArgs,
  parseAuthStatus,
  parsePrintOutput,
  subscriptionEnv,
  usesSubscription
} from '../src/main/claude-code/cli'

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'js-claude-cli-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** A fake `claude` (a shell script): answers --version, auth status and -p, and reports what it was given. */
function fakeClaude(dir: string): string {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'claude')
  writeFileSync(
    path,
    `#!/bin/sh
case "$1" in
  --version) echo "2.1.334 (Claude Code)";;
  auth) echo '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","email":"x@example.com","orgId":"o1","subscriptionType":"pro"}';;
  -p)
    files=$(ls -A | wc -l | tr -d ' ')
    case "$*" in *--bare*) bare=yes;; *) bare=no;; esac
    echo "{\\"type\\":\\"result\\",\\"subtype\\":\\"success\\",\\"is_error\\":false,\\"result\\":\\"OK key=\${ANTHROPIC_API_KEY:-none} files=$files bare=$bare pwd=$(pwd)\\",\\"num_turns\\":1,\\"duration_ms\\":5,\\"total_cost_usd\\":0.01,\\"session_id\\":\\"s1\\",\\"usage\\":{\\"input_tokens\\":10,\\"output_tokens\\":2}}";;
esac
`
  )
  chmodSync(path, 0o755)
  return path
}

describe('plan 8.2: finding the installed Claude Code', () => {
  it('finds it outside PATH: the desktop app copy (newest version first) and the editor extension', () => {
    const desktop = join(home, 'Library/Application Support/Claude/claude-code')
    fakeClaude(join(desktop, '2.1.40/aaa/claude.app/Contents/MacOS'))
    fakeClaude(join(desktop, '2.1.334/bbb/claude.app/Contents/MacOS'))
    fakeClaude(join(home, '.vscode/extensions/anthropic.claude-code-2.1.331-darwin-arm64/resources/native-binary'))
    const found = findClaudeBinaries({ PATH: '' }, home)
    expect(found.map((f) => [f.source, f.path.replace(home, '~')])).toEqual([
      ['desktop-app', '~/Library/Application Support/Claude/claude-code/2.1.334/bbb/claude.app/Contents/MacOS/claude'],
      ['desktop-app', '~/Library/Application Support/Claude/claude-code/2.1.40/aaa/claude.app/Contents/MacOS/claude'],
      [
        'editor-extension',
        '~/.vscode/extensions/anthropic.claude-code-2.1.331-darwin-arm64/resources/native-binary/claude'
      ]
    ])
  })

  it('an explicit CLAUDE_CODE_PATH comes first, then PATH, then the standalone install', () => {
    const explicit = fakeClaude(join(home, 'explicit'))
    const onPath = fakeClaude(join(home, 'bin'))
    const local = fakeClaude(join(home, '.local/bin'))
    const found = findClaudeBinaries({ CLAUDE_CODE_PATH: explicit, PATH: join(home, 'bin') }, home)
    expect(found.map((f) => [f.source, f.path])).toEqual([
      ['override', explicit],
      ['path', onPath],
      ['standalone', local]
    ])
    expect(findClaudeBinaries({ PATH: '' }, join(home, 'nobody'))).toEqual([])
  })
})

describe('plan 8.2: the subscription sign-in, never an API key', () => {
  it('names the overrides without values and removes them for every run', () => {
    const env = { ANTHROPIC_API_KEY: 'sk-secret', CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_BASE_URL: '', HOME: '/h' }
    expect(authOverrides(env)).toEqual(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_USE_BEDROCK'])
    expect(subscriptionEnv(env)).toEqual({ HOME: '/h' })
  })

  it('auth status keeps only safe fields: no email, organization or token details', async () => {
    const status = await claudeAuthStatus(fakeClaude(join(home, 'bin')))
    expect(status).toEqual({
      loggedIn: true,
      authMethod: 'claude.ai',
      apiProvider: 'firstParty',
      subscriptionType: 'pro'
    })
    expect(usesSubscription(status)).toBe(true)
    expect(usesSubscription({ ...status!, authMethod: 'console' })).toBe(false)
    expect(usesSubscription({ ...status!, apiProvider: 'bedrock' })).toBe(false)
    expect(usesSubscription({ ...status!, loggedIn: false })).toBe(false)
    expect(parseAuthStatus('Not logged in')).toBeNull()
  })

  it('reads the version', async () => {
    expect(await claudeVersion(fakeClaude(join(home, 'bin')))).toBe('2.1.334')
  })
})

describe('plan 8.2: one offline print call', () => {
  it('runs without tools, MCP, saved session or --bare, in an empty temp folder, with the API key removed', async () => {
    const result = await claudePrintOffline(fakeClaude(join(home, 'bin')), 'Reply with exactly OK.', {
      env: { ...process.env, ANTHROPIC_API_KEY: 'sk-secret' }
    })
    expect(result.ok).toBe(true)
    expect(result.text).toMatch(/^OK key=none files=0 bare=no pwd=.*job-searcher-claude-/)
    expect(result).toMatchObject({ numTurns: 1, costEstimateUsd: 0.01, usage: { input: 10, output: 2 } })
    expect(JSON.stringify(result)).not.toContain('s1') // no session id
  })

  it('the arguments: no tools, no MCP, JSON output, optional model and schema, never --bare', () => {
    const args = offlinePrintArgs('hi', { model: 'sonnet', jsonSchema: { type: 'object' } })
    expect(args).toEqual([
      '-p',
      'hi',
      '--tools',
      '',
      '--disallowedTools',
      'mcp__*',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--output-format',
      'json',
      '--model',
      'sonnet',
      '--json-schema',
      '{"type":"object"}'
    ])
    expect(args).not.toContain('--bare')
  })

  it('output that is not the documented JSON is not a result', () => {
    expect(parsePrintOutput('Error: usage limit reached')).toMatchObject({ text: null, isError: null })
    expect(parsePrintOutput('{"type":"result","is_error":true,"result":"Limit reached"}')).toMatchObject({
      isError: true,
      text: 'Limit reached'
    })
  })
})
