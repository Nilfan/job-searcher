import type { JobRow } from '@contract/types'
import { useI18n } from '@/shared/i18n'

const FIT_TONE = { fits: 'ok', unclear: 'warn', violates: 'bad' } as const
const CONFIRMATION_TONE = { confirmed: 'ok', partial: 'warn', unconfirmed: 'bad' } as const

/**
 * Plan 8.1: why a row is dimmed, as text. "closed_confirmed": the search found positive evidence that the posting
 * is closed; "closed_user" / "not_found": the user set that validity by hand; "not_suitable": the user's status.
 * Null = the row is not dimmed. The table dims exactly these rows (`isDimmed`).
 */
export type DimReason = 'closed_confirmed' | 'closed_user' | 'not_found' | 'not_suitable'

export function dimReason(job: JobRow): DimReason | null {
  if (job.validity === 'closed')
    return job.validitySource === 'search' && job.finding.liveness.status === 'closed'
      ? 'closed_confirmed'
      : 'closed_user'
  if (job.validity === 'not_found') return 'not_found'
  if (job.status === 'not_suitable') return 'not_suitable'
  return null
}

export const isDimmed = (job: JobRow): boolean => dimReason(job) !== null

/** The chip that says why a row is dimmed; for a closed posting it replaces "Vacancy is open". */
function DimChip({ reason }: { reason: DimReason }) {
  const { t } = useI18n()
  return (
    <span className="badge bad dim-reason" title={t(`dim.hint.${reason}`)}>
      {t(`dim.${reason}`)}
    </span>
  )
}

/**
 * Stage 8: the three parts of a job's assessment, as separate labelled chips: rule fit, the model's interest
 * estimate (never the user's stars), and how well the facts are confirmed. Nothing for a job without one.
 * Plan 8.1: no wrapper of its own — the chips go into the row's one indicator line, after the country fits.
 */
export function AssessmentChips({ job }: { job: JobRow }) {
  const { t } = useI18n()
  const a = job.assessment
  const dim = dimReason(job)
  // A closed posting never shows "Vacancy is open: …" next to "Closed".
  const closed = dim === 'closed_confirmed' || dim === 'closed_user'
  if (!a) return dim ? <DimChip reason={dim} /> : null
  return (
    <>
      <span className={`badge ${FIT_TONE[a.constraintsFit]}`} title={t('assess.fit.hint')}>
        {t('assess.fit.label')}: {t(`assess.fit.${a.constraintsFit}`)}
      </span>
      <span className="badge" title={t('assess.interest.hint')}>
        {t('assess.interest.label')}: {t(`assess.interest.${a.interest}`)}
      </span>
      {!closed && (
        <span className={`badge ${CONFIRMATION_TONE[a.confirmation]}`} title={t('assess.confirmation.hint')}>
          {t('assess.confirmation.label')}: {t(`assess.confirmation.${a.confirmation}`)}
        </span>
      )}
      {dim && <DimChip reason={dim} />}
    </>
  )
}

/**
 * "Why this job": what the selection rests on — hard rules, direction, the preferences and areas it speaks for or
 * against, the model's interest reasons — and the conditions that stay unknown.
 */
export function AssessmentDetails({ job }: { job: JobRow }) {
  const { t } = useI18n()
  const a = job.assessment
  const f = job.finding
  const unknown: string[] = []
  if (f.workAuthorization.status === 'not_disclosed') unknown.push(t('assess.unknown.workAuth'))
  if (f.countryFits.some((c) => c.status === 'unclear'))
    unknown.push(
      t('assess.unknown.countries', {
        list: f.countryFits
          .filter((c) => c.status === 'unclear')
          .map((c) => c.country)
          .join(', ')
      })
    )
  if (job.salaries.length === 0) unknown.push(t('assess.unknown.salary'))
  if (f.liveness.status !== 'open_confirmed') unknown.push(t('assess.unknown.liveness'))
  return (
    <section className="job-assessment">
      <h4>{t('assess.title')}</h4>
      {!a ? (
        <div className="muted">{t('assess.none')}</div>
      ) : (
        <>
          <div>
            <b>{t('assess.fit.label')}:</b> {t(`assess.fit.${a.constraintsFit}`)}
            {a.constraintNotes.length > 0 && (
              <span className="muted"> — {a.constraintNotes.map((n) => t(`assess.note.${n}`)).join('; ')}</span>
            )}
          </div>
          {a.hardRules.length > 0 && (
            <ul className="assess-list">
              {a.hardRules.map((r, i) => (
                <li key={i} className={`rule ${r.status}`}>
                  {r.status === 'met' ? '✓' : r.status === 'violated' ? '✗' : '?'} {r.rule}
                  {r.reason && <span className="muted"> — {r.reason}</span>}
                </li>
              ))}
            </ul>
          )}
          {a.direction.status !== 'not_applicable' && (
            <div>
              <b>{t('assess.direction')}:</b> {t(`assess.direction.${a.direction.status}`)}
              {a.direction.reason && <span className="muted"> — {a.direction.reason}</span>}
            </div>
          )}
          {a.preferences.length > 0 && (
            <div>
              <b>{t('assess.preferences')}:</b>
              <ul className="assess-list">
                {a.preferences.map((p) => (
                  <li key={p.id} className={p.effect}>
                    {p.effect === 'supports' ? '+' : '−'} {t(`assess.prefKind.${p.kind}`)}: «{p.text}»
                    {p.reason && <span className="muted"> — {p.reason}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <b>{t('assess.interest.label')}:</b> {t(`assess.interest.${a.interest}`)}
            {a.reasons.length > 0 && <span className="muted"> — {a.reasons.join('; ')}</span>}
          </div>
          <div className="muted small">{t('assess.interest.hint')}</div>
          <div>
            {dimReason(job)?.startsWith('closed') ? (
              <b>{t(`dim.${dimReason(job)!}`)}</b>
            ) : (
              <>
                <b>{t('assess.confirmation.label')}:</b> {t(`assess.confirmation.${a.confirmation}`)}
              </>
            )}
          </div>
        </>
      )}
      {unknown.length > 0 && <div className="muted">{t('assess.unknown', { list: unknown.join('; ') })}</div>}
    </section>
  )
}
