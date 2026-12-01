import { useMemo, useState } from 'react'
import type { Schedule, ScheduleInput, ScheduleKind } from '@contract/types'
import { createSchedule, EMPTY_SCHEDULE, toScheduleInput, updateSchedule, WEEKDAYS } from '@/entities/schedule'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDay, todayLocal, weekdayNames } from '@/shared/lib'

const KINDS: ScheduleKind[] = ['dates', 'weekly', 'biweekly']

/** Create a plan (`schedule` = null) or edit one; `onClose` runs after a save or on cancel. */
export function ScheduleForm(props: { schedule: Schedule | null; onClose(): void }) {
  const { t, locale } = useI18n()
  const names = useMemo(() => weekdayNames(locale), [locale])
  const { schedule } = props
  const [form, setForm] = useState<ScheduleInput>(schedule ? toScheduleInput(schedule) : EMPTY_SCHEDULE)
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
      if (schedule) await updateSchedule(schedule.id, form)
      else await createSchedule(form)
      props.onClose()
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  return (
    <div className="card editor">
      <h3>{schedule ? t('schedule.editTitle') : t('schedule.newTitle')}</h3>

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
        <button onClick={props.onClose}>{t('schedule.cancel')}</button>
      </div>
    </div>
  )
}
