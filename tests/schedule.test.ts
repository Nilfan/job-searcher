import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScheduleInput } from '../src/shared/types'
import { AppDb } from '../src/main/db'
import { dueOccurrence, latestOccurrence, nextOccurrence, validateSchedule } from '../src/main/schedule-rules'
import { Scheduler } from '../src/main/scheduler'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { makeResult } from './fixtures'

// Local times. 2026-12-01 is a Tuesday.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)
const iso = (d: Date | null) =>
  d &&
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

const weekly: ScheduleInput = {
  kind: 'weekly',
  dates: [],
  weekdays: [1, 4],
  time: '09:00',
  anchorDate: null,
  enabled: true,
  runIfRecent: false
}

describe('schedule rules', () => {
  it('weekly: next and latest launch on the chosen weekdays', () => {
    const now = at(2026, 12, 1, 12) // Tue noon
    expect(iso(nextOccurrence(weekly, now))).toBe('2026-12-03 09:00') // Thu
    expect(iso(latestOccurrence(weekly, now))).toBe('2026-11-30 09:00') // Mon
    expect(iso(nextOccurrence(weekly, at(2026, 11, 30, 8, 59)))).toBe('2026-11-30 09:00')
    expect(iso(nextOccurrence(weekly, at(2026, 11, 30, 9, 0)))).toBe('2026-12-03 09:00') // strictly after
  })

  it('every 2 weeks: only even weeks counted from the anchor week', () => {
    const s: ScheduleInput = { ...weekly, kind: 'biweekly', weekdays: [1], anchorDate: '2026-12-02' } // anchor week = Nov 30
    expect(iso(nextOccurrence(s, at(2026, 11, 30, 10)))).toBe('2026-12-14 09:00') // skips Dec 7
    expect(iso(nextOccurrence(s, at(2026, 11, 29, 10)))).toBe('2026-11-30 09:00')
    expect(iso(latestOccurrence(s, at(2026, 12, 20, 10)))).toBe('2026-12-14 09:00')
    expect(latestOccurrence(s, at(2026, 11, 25, 10))).toBeNull() // before the anchor week
  })

  it('on dates: one or several specific days', () => {
    const s: ScheduleInput = { ...weekly, kind: 'dates', dates: ['2026-12-10', '2026-12-05'], weekdays: [] }
    expect(iso(nextOccurrence(s, at(2026, 12, 1)))).toBe('2026-12-05 09:00')
    expect(iso(nextOccurrence(s, at(2026, 12, 6)))).toBe('2026-12-10 09:00')
    expect(nextOccurrence(s, at(2026, 12, 11))).toBeNull()
    expect(iso(latestOccurrence(s, at(2026, 12, 11)))).toBe('2026-12-10 09:00')
  })

  it('is due only after the moment it was last handled, and never when off', () => {
    const now = at(2026, 12, 1, 12)
    expect(iso(dueOccurrence(weekly, at(2026, 11, 29), now))).toBe('2026-11-30 09:00') // missed Monday → due once
    expect(dueOccurrence(weekly, at(2026, 11, 30, 9), now)).toBeNull() // already handled
    expect(dueOccurrence({ ...weekly, enabled: false }, at(2026, 11, 29), now)).toBeNull()
  })

  it('validates input', () => {
    const now = at(2026, 12, 1)
    expect(validateSchedule({ ...weekly, kind: 'biweekly', weekdays: [4, 1, 1] }, now)).toEqual({
      ...weekly,
      kind: 'biweekly',
      weekdays: [1, 4],
      anchorDate: '2026-12-01'
    })
    expect(() => validateSchedule({ ...weekly, weekdays: [] }, now)).toThrow(/E:badSchedule\|weekdays/)
    expect(() => validateSchedule({ ...weekly, weekdays: [8] }, now)).toThrow(/E:badSchedule/)
    expect(() => validateSchedule({ ...weekly, time: '25:00' }, now)).toThrow(/E:badSchedule\|time/)
    expect(() => validateSchedule({ ...weekly, kind: 'dates', dates: [] }, now)).toThrow(/E:badSchedule\|dates/)
    expect(() => validateSchedule({ ...weekly, kind: 'dates', dates: ['2026-02-30'] }, now)).toThrow(/dates/)
    expect(() => validateSchedule({ ...weekly, kind: 'hourly' as never }, now)).toThrow(/kind/)
  })
})

describe('Scheduler', () => {
  let dir: string
  let db: AppDb
  let clock: Date
  let adapter: FakeResearchAdapter
  let search: SearchService
  let changed: number
  const scheduler = () =>
    new Scheduler({ db, search, onProgress: () => {}, onChanged: () => changed++, now: () => clock })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'js-sched-'))
    db = new AppDb(join(dir, 'app.db'))
    db.setResume('cv.txt', 'Senior Frontend Engineer with React')
    adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult()))
    search = new SearchService({ db, adapter, model: () => null, canUse: async () => true, now: () => clock })
    changed = 0
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('a new plan does not fire for times before it was created', () => {
    clock = at(2026, 12, 1, 12)
    const s = scheduler()
    s.create(weekly)
    expect(s.tick()).toBeNull()
    expect(s.list()[0].nextRunAt).toBe(at(2026, 12, 3, 9).toISOString())
  })

  it('several plans due at once start one search, recorded on each; no second fire', async () => {
    clock = at(2026, 11, 29, 12) // Sunday
    const s = scheduler()
    s.create(weekly) // Mon 09:00
    s.create({ ...weekly, weekdays: [1], time: '08:30' }) // Mon 08:30
    clock = at(2026, 11, 30, 9, 1)
    await s.tick()
    const runs = db.lastRun()
    expect(runs?.trigger).toBe('schedule')
    expect(runs?.status).toBe('completed')
    expect(adapter.prompts).toHaveLength(1)
    expect(s.list().map((x) => [x.lastResult, x.lastRunId])).toEqual([
      ['started', runs?.id],
      ['started', runs?.id]
    ])
    expect(s.tick()).toBeNull() // already handled
    expect(changed).toBeGreaterThan(0)
  })

  it('a launch missed while the app was closed fires once on start', async () => {
    clock = at(2026, 11, 20, 12)
    scheduler().create(weekly)
    clock = at(2026, 12, 1, 12) // app was off on Nov 23, 26, 30: only the latest launch fires
    const s = scheduler()
    await s.tick()
    expect(adapter.prompts).toHaveLength(1)
    expect(s.tick()).toBeNull()
  })

  it('records why a due plan was skipped and does not retry until its next time', async () => {
    clock = at(2026, 11, 29, 12)
    const s = scheduler()
    s.create({ ...weekly, weekdays: [1, 2] })
    // A manual search started 1.5 hours before the Monday launch → the 2-hour rule skips it.
    clock = at(2026, 11, 30, 7, 30)
    await search.run(() => {})
    clock = at(2026, 11, 30, 9, 0)
    await s.tick()
    expect(s.list()[0].lastResult).toBe('recentRun')
    expect(adapter.prompts).toHaveLength(1)
    clock = at(2026, 11, 30, 10, 0) // rule no longer applies, but Monday's launch was already handled
    expect(s.tick()).toBeNull()
    clock = at(2026, 12, 1, 9, 0) // Tuesday launch
    await s.tick()
    expect(s.list()[0].lastResult).toBe('started')
  })

  it('"run if recent" starts anyway after a recent search, and manual searches are never limited', async () => {
    clock = at(2026, 11, 29, 12)
    const s = scheduler()
    s.create(weekly)
    s.create({ ...weekly, weekdays: [1], runIfRecent: true })
    clock = at(2026, 11, 30, 8, 30)
    await search.run(() => {})
    await search.run(() => {}) // a second manual search right away is allowed
    clock = at(2026, 11, 30, 9, 0)
    await s.tick()
    expect(s.list().map((x) => x.lastResult)).toEqual(['started', 'started'])
    expect(adapter.prompts).toHaveLength(3)
    expect(db.lastRun()?.trigger).toBe('schedule')
  })

  it('skips when a search is already running', async () => {
    clock = at(2026, 11, 29, 12)
    const slow = new SearchService({
      db,
      adapter: new FakeResearchAdapter(() => JSON.stringify(makeResult()), 200),
      model: () => null,
      canUse: async () => true,
      now: () => clock
    })
    const s = new Scheduler({ db, search: slow, onProgress: () => {}, onChanged: () => {}, now: () => clock })
    s.create(weekly)
    const manual = slow.run(() => {})
    clock = at(2026, 11, 30, 9, 1)
    expect(s.tick()).toBeNull()
    expect(s.list()[0].lastResult).toBe('skipped_running')
    await manual
  })

  it('records a missing sign-in as the reason', async () => {
    clock = at(2026, 11, 29, 12)
    const codexLike = Object.assign(new FakeResearchAdapter(), { name: 'codex' as const })
    const signedOut = new SearchService({ db, adapter: codexLike, model: () => null, canUse: async () => false })
    const s = new Scheduler({ db, search: signedOut, onProgress: () => {}, onChanged: () => {}, now: () => clock })
    s.create(weekly)
    clock = at(2026, 11, 30, 9, 1)
    await s.tick()
    expect(s.list()[0].lastResult).toBe('signInFirst')
  })

  it('editing resets the plan; deleting removes it', () => {
    clock = at(2026, 12, 1, 12)
    const s = scheduler()
    const [created] = s.create(weekly)
    expect(s.update(created.id, { ...weekly, enabled: false })[0]).toMatchObject({ enabled: false, nextRunAt: null })
    expect(() => s.update(999, weekly)).toThrow(/E:notFound/)
    expect(s.remove(created.id)).toEqual([])
  })
})
