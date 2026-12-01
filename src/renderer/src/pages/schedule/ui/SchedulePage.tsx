import { useMemo, useState } from 'react'
import {
  describeSchedule,
  removeSchedule,
  scheduleResultText,
  toScheduleInput,
  updateSchedule,
  useSchedules
} from '@/entities/schedule'
import { ScheduleForm } from '@/features/edit-schedule'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime, weekdayNames } from '@/shared/lib'
import { PageTitle } from '@/shared/ui'

export function SchedulePage() {
  const { t, locale } = useI18n()
  const names = useMemo(() => weekdayNames(locale), [locale])
  const schedules = useSchedules()
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  async function act(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  return (
    <div className="section">
      <PageTitle title={t('schedule.title')} info={t('schedule.intro', { tz: timeZone })} infoLabel={t('page.about')} />

      {editing === null && (
        <div className="toolbar">
          <button className="primary" onClick={() => setEditing('new')}>
            {t('schedule.add')}
          </button>
        </div>
      )}

      {editing === 'new' && <ScheduleForm schedule={null} onClose={() => setEditing(null)} />}

      {error && <div className="error-box">{error}</div>}
      {schedules.length === 0 && editing === null && <p className="muted">{t('schedule.empty')}</p>}

      <div className="schedules">
        {schedules.map((s) =>
          editing === s.id ? (
            <ScheduleForm key={s.id} schedule={s} onClose={() => setEditing(null)} />
          ) : (
            <div key={s.id} className={`card schedule ${s.enabled ? '' : 'off'}`}>
              <div className="schedule-main">
                <div className="schedule-title">{describeSchedule(s, t, locale, names)}</div>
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
                    {t('schedule.last', {
                      time: formatDateTime(s.lastResultAt, locale),
                      result: scheduleResultText(s, t)
                    })}
                  </div>
                )}
              </div>
              <div className="schedule-actions">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={(e) =>
                      void act(() => updateSchedule(s.id, { ...toScheduleInput(s), enabled: e.target.checked }))
                    }
                  />
                  {t('schedule.enabled')}
                </label>
                <button onClick={() => setEditing(s.id)} disabled={editing !== null}>
                  {t('schedule.edit')}
                </button>
                <button
                  onClick={() => {
                    if (window.confirm(t('schedule.deleteConfirm'))) void act(() => removeSchedule(s.id))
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
