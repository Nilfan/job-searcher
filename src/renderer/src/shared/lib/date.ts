/** Today as YYYY-MM-DD in local time. */
export function todayLocal(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Short weekday names in the given locale, Monday first (2024-01-01 was a Monday). */
export function weekdayNames(locale: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  return [1, 2, 3, 4, 5, 6, 7].map((d) => fmt.format(new Date(2024, 0, d)))
}

/** A YYYY-MM-DD day as a medium date in the given locale. */
export function formatDay(day: string, locale: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(locale, { dateStyle: 'medium' })
}
