import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClaudeStreamReader } from '../src/main/claude-code/chat'
import { ClaudeLimitsStore, claudeLimitsFrom, currentLimits } from '../src/main/claude-code/limits'

const NOW = new Date('2026-12-05T10:00:00Z')
const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)
const INFO = {
  status: 'allowed_warning',
  resetsAt: at('2026-12-05T13:00:00Z'),
  rateLimitType: 'five_hour',
  utilization: 0.25,
  unifiedWindows: {
    five_hour: { utilization: 0.25, resetsAt: at('2026-12-05T13:00:00Z'), status: 'allowed' },
    seven_day: { utilization: 0.6, resetsAt: at('2026-12-09T08:00:00Z'), status: 'allowed_warning' },
    seven_day_overage_included: { utilization: 0.1, resetsAt: at('2026-12-09T08:00:00Z') }
  }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-claude-limits-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('plan 8.2: Claude limits from the CLI', () => {
  it('reads the 5-hour and weekly windows as percent with their reset times', () => {
    expect(claudeLimitsFrom(INFO, NOW, 'pro')).toEqual({
      windows: [
        { durationMins: 300, usedPercent: 25, resetsAt: '2026-12-05T13:00:00.000Z' },
        { durationMins: 10080, usedPercent: 60, resetsAt: '2026-12-09T08:00:00.000Z' }
      ],
      allowed: true,
      reached: null,
      planType: 'pro',
      checkedAt: NOW.toISOString()
    })
  })

  it('falls back to the documented top-level fields; nothing usable gives nothing', () => {
    const top = claudeLimitsFrom(
      { status: 'rejected', rateLimitType: 'seven_day', utilization: 1.2, resetsAt: at('2026-12-06T00:00:00Z') },
      NOW
    )
    expect(top).toMatchObject({
      windows: [{ durationMins: 10080, usedPercent: 100 }],
      allowed: false,
      reached: 'rejected'
    })
    expect(claudeLimitsFrom({ status: 'allowed' }, NOW)).toBeNull()
    expect(claudeLimitsFrom({ status: 'allowed', rateLimitType: 'seven_day_opus', utilization: 0.5 }, NOW)).toBeNull()
    expect(claudeLimitsFrom('nonsense', NOW)).toBeNull()
  })

  it('a window whose reset time has passed is not shown; none left means nothing to show', () => {
    const limits = claudeLimitsFrom(INFO, NOW)!
    const later = currentLimits(limits, new Date('2026-12-05T14:00:00Z'))
    expect(later).toMatchObject({ state: 'ok', limits: { windows: [{ durationMins: 10080 }] } })
    expect(currentLimits(limits, new Date('2026-12-10T00:00:00Z'))).toEqual({ state: 'none' })
    expect(currentLimits(null, NOW)).toEqual({ state: 'none' })
  })

  it('the store keeps the last limits across a restart', () => {
    const file = join(dir, 'claude-limits.json')
    const store = new ClaudeLimitsStore(file, () => NOW)
    expect(store.get()).toEqual({ state: 'none' })
    expect(store.update({ status: 'allowed' }, 'pro')).toBeNull()
    expect(store.update(INFO, 'pro')).toMatchObject({ state: 'ok' })
    expect(new ClaudeLimitsStore(file, () => NOW).get()).toMatchObject({ state: 'ok', limits: { planType: 'pro' } })
  })

  it('the stream reader keeps the rate limit info of the answer and shows nothing for it', () => {
    const r = new ClaudeStreamReader()
    expect(r.read(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: INFO, session_id: 's' }))).toEqual([])
    expect(r.rateLimit).toEqual(INFO)
  })
})
