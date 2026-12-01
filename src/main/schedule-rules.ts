import { appError } from '../shared/errors'
import type { ScheduleInput } from '../shared/types'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
/** How far back/forward weekday rules are scanned: two full weeks cover "every 2 weeks". */
const SCAN_DAYS = 15

function isDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

/** Local calendar day as YYYY-MM-DD. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Checks and normalizes user input; throws E:badSchedule. */
export function validateSchedule(input: ScheduleInput, now = new Date()): ScheduleInput {
  if (!input || !['dates', 'weekly', 'biweekly'].includes(input.kind)) throw appError('badSchedule', 'kind')
  if (typeof input.time !== 'string' || !TIME.test(input.time)) throw appError('badSchedule', 'time')
  const base = {
    kind: input.kind,
    time: input.time,
    enabled: input.enabled !== false,
    runIfRecent: input.runIfRecent === true
  }
  if (input.kind === 'dates') {
    const dates = [...new Set(Array.isArray(input.dates) ? input.dates : [])].filter((d) => typeof d === 'string')
    if (dates.length === 0 || !dates.every(isDate)) throw appError('badSchedule', 'dates')
    return { ...base, dates: dates.sort(), weekdays: [], anchorDate: null }
  }
  const weekdays = [...new Set(Array.isArray(input.weekdays) ? input.weekdays : [])]
  if (weekdays.length === 0 || !weekdays.every((d) => Number.isInteger(d) && d >= 1 && d <= 7))
    throw appError('badSchedule', 'weekdays')
  const anchorDate = input.kind === 'biweekly' ? (input.anchorDate ?? localDay(now)) : null
  if (anchorDate !== null && !isDate(anchorDate)) throw appError('badSchedule', 'anchorDate')
  return { ...base, dates: [], weekdays: weekdays.sort((a, b) => a - b), anchorDate }
}

function at(day: Date, time: string): Date {
  const [h, m] = time.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0)
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
function isoWeekday(day: Date): number {
  return ((day.getDay() + 6) % 7) + 1
}

/** Whole days since epoch for a local calendar day, immune to DST shifts. */
function dayNumber(day: Date): number {
  return Math.round(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86_400_000)
}

/** Monday-based week index of a day, relative to the anchor's week. */
function weekOffset(day: Date, anchor: string): number {
  const [y, m, d] = anchor.split('-').map(Number)
  const a = new Date(y, m - 1, d)
  const mondayOf = (x: Date) => dayNumber(x) - (isoWeekday(x) - 1)
  return Math.floor((mondayOf(day) - mondayOf(a)) / 7)
}

function dayMatches(s: ScheduleInput, day: Date): boolean {
  if (!s.weekdays.includes(isoWeekday(day))) return false
  if (s.kind === 'weekly') return true
  const offset = weekOffset(day, s.anchorDate!)
  return offset >= 0 && offset % 2 === 0
}

function addDays(day: Date, n: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n)
}

/** The most recent launch time at or before `now`, or null. */
export function latestOccurrence(s: ScheduleInput, now: Date): Date | null {
  if (s.kind === 'dates') {
    const past = s.dates.map((d) => at(new Date(`${d}T00:00:00`), s.time)).filter((t) => t <= now)
    return past.length ? past.reduce((a, b) => (a > b ? a : b)) : null
  }
  for (let i = 0; i <= SCAN_DAYS; i++) {
    const day = addDays(now, -i)
    const t = at(day, s.time)
    if (t <= now && dayMatches(s, day)) return t
  }
  return null
}

/** The next launch time strictly after `now`, or null. */
export function nextOccurrence(s: ScheduleInput, now: Date): Date | null {
  if (s.kind === 'dates') {
    const future = s.dates.map((d) => at(new Date(`${d}T00:00:00`), s.time)).filter((t) => t > now)
    return future.length ? future.reduce((a, b) => (a < b ? a : b)) : null
  }
  for (let i = 0; i <= SCAN_DAYS; i++) {
    const day = addDays(now, i)
    const t = at(day, s.time)
    if (t > now && dayMatches(s, day)) return t
  }
  return null
}

/**
 * A schedule is due when its latest launch time is after the moment it was last handled
 * (created, edited or fired). This also covers a launch missed while the computer was off: it fires once.
 */
export function dueOccurrence(s: ScheduleInput, lastHandledAt: Date, now: Date): Date | null {
  if (!s.enabled) return null
  const latest = latestOccurrence(s, now)
  return latest && latest > lastHandledAt ? latest : null
}
