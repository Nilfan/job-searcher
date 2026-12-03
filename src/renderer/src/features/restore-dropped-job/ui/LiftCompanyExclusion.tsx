import { useState } from 'react'
import type { DroppedJob } from '@contract/types'
import { liftCompanyExclusion } from '@/entities/dropped-job'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'

/**
 * "Lift exclusion…" for a job dropped because its company is on the user's blacklist, offered only when the user
 * set that status by hand (Stage 3.9). The dialog says that only this exclusion is removed, and lets the user pick
 * which dropped jobs of the company return to "Found jobs". Other rules still apply to later searches.
 */
export function LiftCompanyExclusion(props: { job: DroppedJob; all: DroppedJob[]; onRestored?(): void }) {
  const { t } = useI18n()
  const company = props.job.companyNow
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const candidates = company
    ? props.all.filter((d) => d.companyNow?.id === company.id && !d.restoredJobId && d.url)
    : []
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const ref = useModalDialog(open, {
    onOpen: () => {
      setError(null)
      setPicked(new Set(candidates.map((d) => d.id)))
    },
    busy
  })
  if (!company || company.statusSource !== 'manual' || (company.status !== 'rejected' && company.status !== 'excluded'))
    return null

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await liftCompanyExclusion(company!.id, [...picked])
      setOpen(false)
      if (picked.size > 0) props.onRestored?.()
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button className="link small" onClick={() => setOpen(true)}>
        {t('dropped.lift')}
      </button>
      <dialog ref={ref} className="settings confirm-dialog" onClose={ownClose(() => setOpen(false))}>
        <h3>{t('dropped.liftTitle', { company: props.job.company })}</h3>
        <p>{t('dropped.liftWhat', { status: t(`companyStatus.${company.status}`) })}</p>
        {candidates.length > 0 ? (
          <>
            <p className="small">{t('dropped.liftPick')}</p>
            <ul className="fill-list small">
              {candidates.map((d) => (
                <li key={d.id}>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={picked.has(d.id)}
                      onChange={(e) => {
                        const next = new Set(picked)
                        if (e.target.checked) next.add(d.id)
                        else next.delete(d.id)
                        setPicked(next)
                      }}
                    />
                    {d.title ?? d.company}
                  </label>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted small">{t('dropped.liftNoJobs')}</p>
        )}
        <p className="muted small">{t('dropped.liftKeeps')}</p>
        {error && <div className="error-box">{error}</div>}
        <div className="toolbar end">
          <button autoFocus onClick={() => setOpen(false)}>
            {t('prefs.cancel')}
          </button>
          <button className="primary" disabled={busy} onClick={() => void confirm()}>
            {t('dropped.liftConfirm', { n: picked.size })}
          </button>
        </div>
      </dialog>
    </>
  )
}
