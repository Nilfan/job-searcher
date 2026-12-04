import { useState } from 'react'
import type { SalaryItemState } from '@contract/search/salary-constants'
import { cancelSalary, useSalaryRun } from '@/entities/job'
import { translateError, useI18n } from '@/shared/i18n'
import { CloseIcon, StopIcon } from '@/shared/ui'

const BADGE: Partial<Record<SalaryItemState, string>> = { found: 'ok', insufficient: 'warn', error: 'bad' }

/**
 * Progress and result of the current or last salary research, per job: found, not found (insufficient data),
 * skipped, error, cancelled. Shown while it runs and after it, until closed.
 */
export function SalaryProgress() {
  const { t } = useI18n()
  const run = useSalaryRun()
  const [closedAt, setClosedAt] = useState<string | null>(null)
  if (run.items.length === 0 || (!run.running && run.finishedAt === closedAt)) return null

  const count = (s: SalaryItemState) => run.items.filter((i) => i.state === s).length
  const done = run.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length

  return (
    <div className="card fill-progress" role="status" aria-live="polite">
      <div className="toolbar">
        <b>
          {run.running
            ? t('salaryFill.running', { done, n: run.items.length })
            : t('salaryFill.finished', {
                found: count('found'),
                insufficient: count('insufficient'),
                skipped: count('skipped'),
                error: count('error')
              })}
        </b>
        {run.model && <span className="muted small">{run.model}</span>}
        {run.running && (
          <button className="danger-outline stop-button" onClick={() => void cancelSalary()}>
            <StopIcon />
            {t('salaryFill.stop')}
          </button>
        )}
      </div>
      {!run.running && (
        <button
          className="icon card-close"
          onClick={() => setClosedAt(run.finishedAt)}
          aria-label={t('salaryFill.closeResult')}
          title={t('salaryFill.closeResult')}
        >
          <CloseIcon />
        </button>
      )}
      <ul className="fill-list small">
        {run.items.map((i) => (
          <li key={i.id}>
            <b>{i.title}</b> <span className="muted">— {i.company}</span>{' '}
            <span className={`badge ${BADGE[i.state] ?? ''}`}>{t(`salaryFill.state.${i.state}`)}</span>
            {i.message && (
              <span className="muted"> {i.message.startsWith('E:') ? translateError(t, i.message) : i.message}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
