import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CodexAuth, extractLoginUrl, parseAuthMode } from '../src/main/auth'
import { codexEnv } from '../src/main/codex-cli'
import { parseModelCatalog } from '../src/main/models'

describe('codexEnv', () => {
  it('isolates CODEX_HOME and strips variables that switch to API billing', () => {
    const env = codexEnv('/app/codex-home', {
      PATH: '/bin',
      OPENAI_API_KEY: 'sk-x',
      CODEX_API_KEY: 'sk-y',
      OPENAI_BASE_URL: 'http://evil',
      CODEX_HOME: '/Users/me/.codex',
      ELECTRON_RUN_AS_NODE: '1'
    })
    expect(env).toEqual({ PATH: '/bin', CODEX_HOME: '/app/codex-home' })
  })
})

describe('login helpers', () => {
  it('extracts the sign-in URL from CLI output', () => {
    const out = [
      'Starting local login server on http://localhost:1455.',
      'If your browser did not open, navigate to this URL:',
      '',
      'https://auth.openai.com/oauth/authorize?response_type=code&client_id=abc',
      ''
    ].join('\n')
    expect(extractLoginUrl(out)).toBe('https://auth.openai.com/oauth/authorize?response_type=code&client_id=abc')
    expect(extractLoginUrl('no url here')).toBeNull()
  })
  it('only ChatGPT mode counts as ChatGPT', () => {
    expect(parseAuthMode('Logged in using ChatGPT')).toBe('chatgpt')
    expect(parseAuthMode('Logged in using an API key - sk-***')).toBe('api_key')
  })
})

describe('parseModelCatalog', () => {
  it('keeps listed models ordered by priority and skips hidden or malformed ones', () => {
    const models = parseModelCatalog({
      models: [
        {
          slug: 'b',
          display_name: 'B',
          description: 'second',
          visibility: 'list',
          priority: 2,
          default_reasoning_level: 'medium',
          supported_reasoning_levels: [{ effort: 'low', description: 'fast' }, { effort: 'medium' }, { nope: 1 }]
        },
        { slug: 'hidden', visibility: 'hide', priority: 0 },
        { slug: 'a', visibility: 'list', priority: 1 },
        { display_name: 'no slug', visibility: 'list' },
        'garbage'
      ]
    })
    expect(models.map((m) => m.slug)).toEqual(['a', 'b'])
    expect(models[0]).toEqual({ slug: 'a', displayName: 'a', description: '', defaultEffort: null, efforts: [] })
    expect(models[1].efforts).toEqual([
      { effort: 'low', description: 'fast' },
      { effort: 'medium', description: '' }
    ])
  })
  it('returns an empty list for unexpected JSON', () => {
    expect(parseModelCatalog(null)).toEqual([])
    expect(parseModelCatalog({ models: 'x' })).toEqual([])
  })
})

// Runs the real bundled CLI against an empty Codex home: no network, no plan usage.
describe('CodexAuth with a fresh app home (real CLI)', () => {
  const home = mkdtempSync(join(tmpdir(), 'js-codex-home-'))
  afterAll(() => rmSync(home, { recursive: true, force: true }))

  it('is signed out even if ~/.codex has a login, so the chat stays locked', async () => {
    const auth = new CodexAuth(home)
    expect((await auth.status()).state).toBe('signed_out')
    expect(await auth.canUse()).toBe(false)
  }, 30_000)
})
