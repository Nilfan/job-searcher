import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Schedule, ScheduleInput, ScheduleKind } from '../../../shared/types'
import { translateError, useI18n, type MessageKey, type Translate } from '../i18n'
import { formatDateTime } from '../lib/format'

const KINDS: ScheduleKind[] = ['dates', 'weekly', 'biweekly']
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

function todayLocal(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Short weekday names in the UI language, Monday first (2024-01-01 was a Monday). */
function weekdayNames(locale: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  return WEEKDAYS.map((d) => fmt.format(new Date(2024, 0, d)))
}

function formatDay(day: string, locale: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(locale, { dateStyle: 'medium' })
}

function describe(s: ScheduleInput, t: Translate, locale: string, names: string[]): string {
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

function resultText(s: Schedule, t: Translate): string {
  if (s.lastResult === 'started') return t('schedule.result.started')
  if (s.lastResult === 'skipped_running') return t('schedule.result.skipped_running')
  return t('schedule.result.skipped', { reason: t(`errors.${s.lastResult}` as MessageKey) })
}

function ScheduleEditor(props: {
  initial: ScheduleInput
  title: string
  onSave(input: ScheduleInput): Promise<void>
  onCancel(): void
}) {
  const { t, locale } = useI18n()
  const names = useMemo(() => weekdayNames(locale), [locale])
  const [form, setForm] = useState<ScheduleInput>(props.initial)
  const [dateInput, setDateInput] = useState(todayLocal())
  const [error, setError] = useState<string | null>(null)

  const addDate = () => {
    if (dateInput && !form.dates.includes(dateInput)) setForm({ ...form, dates: [...form.dates, dateInput].sort() })
  }
  const toggleDay = (d: number) =>
    setForm({
      ...form,
      weekdays: form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d].sort()
    })
  const valid = form.time && (form.kind === 'dates' ? form.dates.length > 0 : form.weekdays.length > 0)

  async function save() {
    setError(null)
    try {
      await props.onSave(form)
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  return (
    <div className="card editor">
      <h3>{props.title}</h3>

      <div className="field">
        <span>{t('schedule.repeat')}</span>
        <div className="segmented">
          {KINDS.map((k) => (
            <button
              key={k}
              className={form.kind === k ? 'active' : ''}
              onClick={() => setForm({ ...form, kind: k, anchorDate: form.anchorDate ?? todayLocal() })}
            >
              {t(`schedule.kind.${k}`)}
            </button>
          ))}
        </div>
      </div>

      {form.kind === 'dates' ? (
        <div className="field">
          <span>{t('schedule.dates')}</span>
          <div className="row-inline">
            <input type="date" value={dateInput} onChange={(e) => setDateInput(e.target.value)} />
            <button onClick={addDate} disabled={!dateInput}>
              {t('schedule.addDate')}
            </button>
          </div>
          <div className="chips">
            {form.dates.map((d) => (
              <span key={d} className="chip">
                {formatDay(d, locale)}
                <button className="x" onClick={() => setForm({ ...form, dates: form.dates.filter((x) => x !== d) })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="field">
            <span>{t('schedule.weekdays')}</span>
            <div className="weekdays">
              {WEEKDAYS.map((d) => (
                <button key={d} className={form.weekdays.includes(d) ? 'active' : ''} onClick={() => toggleDay(d)}>
                  {names[d - 1]}
                </button>
              ))}
            </div>
          </div>
          {form.kind === 'biweekly' && (
            <label className="field">
              <span>{t('schedule.anchor')}</span>
              <input
                type="date"
                value={form.anchorDate ?? todayLocal()}
                onChange={(e) => setForm({ ...form, anchorDate: e.target.value || null })}
              />
            </label>
          )}
        </>
      )}

      <div className="row-fields">
        <label className="field">
          <span>{t('schedule.time')}</span>
          <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
          />
          {t('schedule.enabled')}
        </label>
      </div>

      <label className="checkbox block">
        <input
          type="checkbox"
          checked={form.runIfRecent}
          onChange={(e) => setForm({ ...form, runIfRecent: e.target.checked })}
        />
        {t('schedule.runIfRecent')}
      </label>

      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <button className="primary" disabled={!valid} onClick={() => void save()}>
          {t('schedule.save')}
        </button>
        <button onClick={props.onCancel}>{t('schedule.cancel')}</button>
      </div>
    </div>
  )
}

const EMPTY: ScheduleInput = {
  kind: 'weekly',
  dates: [],
  weekdays: [1],
  time: '09:00',
  anchorDate: null,
  enabled: true,
  runIfRecent: false
}

export function ScheduleSection() {
  const { t, locale } = useI18n()
  const names = useMemo(() => weekdayNames(locale), [locale])
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  const load = useCallback(async () => setSchedules(await window.api.schedules.list()), [])

  useEffect(() => {
    void load()
    const id = window.api.onEvent((e) => {
      if (e.type === 'schedules_changed' || e.type === 'search_finished') void load()
    })
    const timer = setInterval(() => void load(), 60_000)
    return () => {
      window.api.offEvent(id)
      clearInterval(timer)
    }
  }, [load])

  async function act(action: Promise<Schedule[]>) {
    setError(null)
    try {
      setSchedules(await action)
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  const toInput = (s: Schedule): ScheduleInput => ({
    kind: s.kind,
    dates: s.dates,
    weekdays: s.weekdays,
    time: s.time,
    anchorDate: s.anchorDate,
    enabled: s.enabled,
    runIfRecent: s.runIfRecent
  })

  return (
    <div className="section">
      <h2>{t('schedule.title')}</h2>
      <p className="muted">{t('schedule.intro', { tz: timeZone })}</p>

      {editing === null && (
        <div className="toolbar">
          <button className="primary" onClick={() => setEditing('new')}>
            {t('schedule.add')}
          </button>
        </div>
      )}

      {editing === 'new' && (
        <ScheduleEditor
          title={t('schedule.newTitle')}
          initial={EMPTY}
          onSave={async (input) => {
            setSchedules(await window.api.schedules.create(input))
            setEditing(null)
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {error && <div className="error-box">{error}</div>}
      {schedules.length === 0 && editing === null && <p className="muted">{t('schedule.empty')}</p>}

      <div className="schedules">
        {schedules.map((s) =>
          editing === s.id ? (
            <ScheduleEditor
              key={s.id}
              title={t('schedule.editTitle')}
              initial={toInput(s)}
              onSave={async (input) => {
                setSchedules(await window.api.schedules.update(s.id, input))
                setEditing(null)
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div key={s.id} className={`card schedule ${s.enabled ? '' : 'off'}`}>
              <div className="schedule-main">
                <div className="schedule-title">{describe(s, t, locale, names)}</div>
                <div className="muted small">
                  {!s.enabled
                    ? t('schedule.off')
                    : s.nextRunAt
                      ? t('schedule.next', { time: formatDateTime(s.nextRunAt, locale) })
                      : t('schedule.noNext')}
                </div>
                {s.runIfRecent && <div className="muted small">{t('schedule.runsIfRecent')}</div>}
                {s.lastResult && s.lastResultAt && (
                  <div className="muted small">
                    {t('schedule.last', { time: formatDateTime(s.lastResultAt, locale), result: resultText(s, t) })}
                  </div>
                )}
              </div>
              <div className="schedule-actions">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={(e) =>
                      void act(window.api.schedules.update(s.id, { ...toInput(s), enabled: e.target.checked }))
                    }
                  />
                  {t('schedule.enabled')}
                </label>
                <button onClick={() => setEditing(s.id)} disabled={editing !== null}>
                  {t('schedule.edit')}
                </button>
                <button
                  onClick={() => {
                    if (window.confirm(t('schedule.deleteConfirm'))) void act(window.api.schedules.remove(s.id))
                  }}
                >
                  {t('schedule.delete')}
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  )
}
