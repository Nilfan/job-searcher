import { useState } from 'react'
import type { FillItemState } from '@contract/search/company-info-constants'
import { cancelCompanyFill, useCompanyFill } from '@/entities/company'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { CloseIcon, StopIcon } from '@/shared/ui'

const BADGE: Partial<Record<FillItemState, string>> = {
  filled: 'ok',
  partial: 'warn',
  needs_clarification: 'warn',
  not_found: 'warn',
  error: 'bad'
}

/**
 * Progress and result of the current or last fill, per company: filled, partial, skipped, needs clarification,
 * not found, error, cancelled. Shown while it runs and after it, until closed. After new facts, it points to the
 * Preferences tab of the page (`onOpenPreferences`), where the company profile is rebuilt.
 */
export function FillProgress(props: { onOpenPreferences?(): void }) {
  const { t } = useI18n()
  const run = useCompanyFill()
  const [closedAt, setClosedAt] = useState<string | null>(null)
  if (run.items.length === 0 || (!run.running && run.finishedAt === closedAt)) return null

  const count = (s: FillItemState) => run.items.filter((i) => i.state === s).length
  const done = run.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length
  const anyFilled = count('filled') + count('partial') > 0

  return (
    <div className="card fill-progress" role="status" aria-live="polite">
      <div className="toolbar">
        <b>
          {run.running
            ? t('fill.running', { done, n: run.items.length })
            : t('fill.finished', { filled: count('filled'), n: run.items.length })}
        </b>
        {run.model && <span className="muted small">{run.model}</span>}
        {run.updateExisting && <span className="badge">{t('fill.updateBadge')}</span>}
        {run.running && (
          <button className="danger-outline stop-button" onClick={() => void cancelCompanyFill()}>
            <StopIcon />
            {t('fill.stop')}
          </button>
        )}
      </div>
      {!run.running && (
        <button
          className="icon card-close"
          onClick={() => setClosedAt(run.finishedAt)}
          aria-label={t('fill.closeResult')}
          title={t('fill.closeResult')}
        >
          <CloseIcon />
        </button>
      )}
      <ul className="fill-list small">
        {run.items.map((i) => (
          <li key={i.id}>
            <b>{i.name}</b>{' '}
            <span className={`badge ${BADGE[i.state] ?? ''}`}>{t(`fill.state.${i.state}` as MessageKey)}</span>
            {/* Partial: the card's completeness column shows what is missing. */}
            {i.message && i.state !== 'partial' && (
              <span className="muted"> {i.message.startsWith('E:') ? translateError(t, i.message) : i.message}</span>
            )}
            {i.kept && i.kept.length > 0 && (
              <div className="muted">
                {t('fill.kept', { fields: i.kept.map((f) => t(`companies.field.${f}` as MessageKey)).join(', ') })}
              </div>
            )}
          </li>
        ))}
      </ul>
      {!run.running && anyFilled && (
        <p className="small">
          {t('fill.nextStep')}{' '}
          {props.onOpenPreferences && (
            <button className="link small" onClick={props.onOpenPreferences}>
              {t('fill.openPreferences')}
            </button>
          )}
        </p>
      )}
    </div>
  )
}
