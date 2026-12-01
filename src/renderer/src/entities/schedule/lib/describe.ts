import type { Schedule, ScheduleInput } from '@contract/types'
import type { MessageKey, Translate } from '@/shared/i18n'
import { formatDay, todayLocal } from '@/shared/lib'

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

export const EMPTY_SCHEDULE: ScheduleInput = {
  kind: 'weekly',
  dates: [],
  weekdays: [1],
  time: '09:00',
  anchorDate: null,
  enabled: true,
  runIfRecent: false
}

export const toScheduleInput = (s: Schedule): ScheduleInput => ({
  kind: s.kind,
  dates: s.dates,
  weekdays: s.weekdays,
  time: s.time,
  anchorDate: s.anchorDate,
  enabled: s.enabled,
  runIfRecent: s.runIfRecent
})

/** One line such as "Every week on Mon, Thu at 09:00"; `names` are weekday names, Monday first. */
export function describeSchedule(s: ScheduleInput, t: Translate, locale: string, names: string[]): string {
  const days = s.weekdays.map((d) => names[d - 1]).join(', ')
  if (s.kind === 'dates')
    return t('schedule.describe.dates', { dates: s.dates.map((d) => formatDay(d, locale)).join(', '), time: s.time })
  if (s.kind === 'weekly') return t('schedule.describe.weekly', { days, time: s.time })
  return t('schedule.describe.biweekly', {
    days,
    time: s.time,
    anchor: formatDay(s.anchorDate ?? todayLocal(), locale)
  })
}

export function scheduleResultText(s: Schedule, t: Translate): string {
  if (s.lastResult === 'started') return t('schedule.result.started')
  if (s.lastResult === 'skipped_running') return t('schedule.result.skipped_running')
  return t('schedule.result.skipped', { reason: t(`errors.${s.lastResult}` as MessageKey) })
}

/** The earliest upcoming launch over all plans (ISO), or null. */
export function nextScheduledRun(schedules: Schedule[]): string | null {
  return (
    schedules
      .map((s) => s.nextRunAt)
      .filter((x): x is string => x !== null)
      .sort()[0] ?? null
  )
}
