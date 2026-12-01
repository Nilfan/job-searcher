import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { parseRateLimits, readRateLimits } from '../src/main/rate-limits'
import { windowLevel } from '../src/renderer/src/entities/usage-limits/model/levels'

const NOW = new Date('2026-12-01T10:00:00Z')

describe('parseRateLimits', () => {
  it('reads both windows, sorted short to long, with reset times', () => {
    const limits = parseRateLimits(
      {
        ordinaryUsageAllowed: true,
        rateLimits: {
          primary: { usedPercent: 41, windowDurationMins: 10080, resetsAt: 1_765_000_000 }, // seconds
          secondary: { usedPercent: 23.4, windowDurationMins: 300, resetsAt: 1_764_590_000_000 }, // ms
          planType: 'plus',
          rateLimitReachedType: null
        }
      },
      NOW
    )
    expect(limits.windows.map((w) => [w.durationMins, w.usedPercent])).toEqual([
      [300, 23.4],
      [10080, 41]
    ])
    expect(limits.windows[1].resetsAt).toBe(new Date(1_765_000_000 * 1000).toISOString())
    expect(limits.windows[0].resetsAt).toBe(new Date(1_764_590_000_000).toISOString())
    expect(limits).toMatchObject({ allowed: true, reached: null, planType: 'plus', checkedAt: NOW.toISOString() })
  })

  it('prefers the "codex" bucket and clamps percentages', () => {
    const limits = parseRateLimits({
      rateLimits: { primary: { usedPercent: 1, windowDurationMins: 300 } },
      rateLimitsByLimitId: {
        codex: { primary: { usedPercent: 130, windowDurationMins: 300 }, rateLimitReachedType: 'rate_limit_reached' }
      },
      ordinaryUsageAllowed: false
    })
    expect(limits.windows).toEqual([{ durationMins: 300, usedPercent: 100, resetsAt: null }])
    expect(limits).toMatchObject({ allowed: false, reached: 'rate_limit_reached' })
  })

  it('gives no windows for an unknown shape', () => {
    expect(parseRateLimits(null).windows).toEqual([])
    expect(parseRateLimits({ rateLimits: { primary: { usedPercent: 'x' } } }).windows).toEqual([])
  })
})

describe('warning level', () => {
  const w = (usedPercent: number) => ({ durationMins: 300, usedPercent, resetsAt: null })
  it('warns at 10% left or less, and marks a used-up or blocked limit', () => {
    expect(windowLevel(w(89), true)).toBe('ok')
    expect(windowLevel(w(90), true)).toBe('low')
    expect(windowLevel(w(99.5), null)).toBe('low')
    expect(windowLevel(w(100), true)).toBe('exhausted')
    expect(windowLevel(w(20), false)).toBe('exhausted')
  })
})

/** A fake `codex app-server`: checks the message order and answers like the real one. */
function fakeServer(mode: 'ok' | 'error' | 'silent' | 'exit') {
  const script = `
    const rl = require('readline').createInterface({ input: process.stdin })
    const seen = []
    const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
    rl.on('line', (line) => {
      const m = JSON.parse(line); seen.push(m.method)
      if (${JSON.stringify(mode)} === 'exit') process.exit(3)
      if (${JSON.stringify(mode)} === 'silent') return
      if (m.method === 'initialize') { out({ method: 'some/notification', params: {} }); out({ id: m.id, result: { userAgent: 'fake' } }) }
      if (m.method === 'account/rateLimits/read') {
        if (seen.join() !== 'initialize,initialized,account/rateLimits/read') return out({ id: m.id, error: { code: 1, message: 'bad order: ' + seen.join() } })
        if (${JSON.stringify(mode)} === 'error') return out({ id: m.id, error: { code: -32000, message: 'codex account authentication required to read rate limits' } })
        out({ id: m.id, result: { ordinaryUsageAllowed: true, rateLimits: { primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1765000000 } } } })
      }
    })`
  return () => spawn(process.execPath, ['-e', script], { stdio: ['pipe', 'pipe', 'pipe'] })
}

describe('readRateLimits (JSON-RPC over stdio)', () => {
  it('initializes, then reads the limits', async () => {
    const limits = await readRateLimits('/unused', fakeServer('ok'))
    expect(limits.windows).toEqual([
      { durationMins: 300, usedPercent: 42, resetsAt: new Date(1765000000 * 1000).toISOString() }
    ])
  })

  it('passes on the server error', async () => {
    await expect(readRateLimits('/unused', fakeServer('error'))).rejects.toThrow(/authentication required/)
  })

  it('gives up after a timeout and when the process exits', async () => {
    await expect(readRateLimits('/unused', fakeServer('silent'), 300)).rejects.toThrow(/did not answer in time/)
    await expect(readRateLimits('/unused', fakeServer('exit'))).rejects.toThrow(/exited \(3\)/)
  })
})
