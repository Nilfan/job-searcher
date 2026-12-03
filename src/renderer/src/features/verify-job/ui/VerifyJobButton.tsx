import { useState } from 'react'
import type { JobRow } from '@contract/types'
import { cancelJobVerify, useVerifyingJob, verifyJob } from '@/entities/job'
import { translateError, useI18n } from '@/shared/i18n'
import { StopIcon, ownClose, useModalDialog } from '@/shared/ui'
import { useAiBusy } from '@/entities/ai-activity'

/**
 * "Verify vacancy" for a job added by hand from dropped jobs: after a confirmation, a web check opens the job's
 * own link and checks it against the profile, then fills the job's record. One check at a time.
 */
export function VerifyJobButton(props: { job: JobRow; onResult(error: unknown): void }) {
  const { t } = useI18n()
  const verifying = useVerifyingJob()
  const [confirming, setConfirming] = useState(false)
  const ref = useModalDialog(confirming)
  const mine = verifying === props.job.id
  const ai = useAiBusy('job_verify')

  async function start() {
    setConfirming(false)
    props.onResult(null)
    try {
      await verifyJob(props.job.id)
    } catch (e) {
      props.onResult(new Error(`${props.job.title}: ${translateError(t, e)}`))
    }
  }

  return (
    <span className="verify-job">
      {mine ? (
        <>
          <span className="small">{t('verify.running')}</span>
          <button className="danger-outline stop-button" onClick={() => void cancelJobVerify()}>
            <StopIcon />
            {t('fill.stop')}
          </button>
        </>
      ) : (
        <button
          className="primary small-button"
          disabled={verifying !== null || ai.blocked}
          title={ai.reason ?? (verifying !== null ? t('verify.busy') : t('verify.hint'))}
          onClick={() => setConfirming(true)}
        >
          {t('verify.button')}
        </button>
      )}
      <dialog ref={ref} className="settings confirm-dialog" onClose={ownClose(() => setConfirming(false))}>
        <h3>{t('verify.title')}</h3>
        <p>
          <b>{props.job.title}</b> — {props.job.company}
        </p>
        <p className="small">{t('verify.what')}</p>
        <p className="muted small">{t('verify.keeps')}</p>
        <div className="toolbar end">
          <button autoFocus onClick={() => setConfirming(false)}>
            {t('prefs.cancel')}
          </button>
          <button className="primary" disabled={ai.blocked} title={ai.reason} onClick={() => void start()}>
            {t('verify.button')}
          </button>
        </div>
      </dialog>
    </span>
  )
}
