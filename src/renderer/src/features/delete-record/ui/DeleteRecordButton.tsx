import { useState } from 'react'
import { BLOCKED_BY } from '@contract/data'
import type { CompanyRecord, JobRow } from '@contract/types'
import { useAiActivity } from '@/entities/ai-activity'
import { translateError, useI18n } from '@/shared/i18n'
import { ConfirmDialog } from '@/shared/ui'

/** Shared by both buttons: confirmation, the busy guard and the error. */
function DeleteButton(props: {
  kind: 'companies' | 'jobs'
  label: string
  title: string
  deletes: string[]
  keeps: string[]
  warning?: string | null
  onDelete(): Promise<void>
}) {
  const { t } = useI18n()
  const activity = useAiActivity()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = activity && BLOCKED_BY[props.kind].includes(activity.kind) ? activity.kind : null

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await props.onDelete()
      setOpen(false)
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className="danger-outline small-button"
        disabled={running !== null}
        title={running ? t('data.busy', { what: t(`ai.kind.${running}`) }) : undefined}
        onClick={() => {
          setError(null)
          setOpen(true)
        }}
      >
        {props.label}
      </button>
      <ConfirmDialog
        open={open}
        title={props.title}
        deletes={props.deletes}
        keeps={props.keeps}
        warning={props.warning}
        irreversible={t('data.irreversible')}
        confirmLabel={t('data.confirm')}
        cancelLabel={t('prefs.cancel')}
        error={error}
        busy={busy}
        onConfirm={() => void confirm()}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

/** "Delete company" in its card: the card with rating, note, facts and list status; its jobs stay (Stage 3.9). */
export function DeleteCompanyButton(props: { company: CompanyRecord; linkedJobs: number }) {
  const { t } = useI18n()
  const c = props.company
  const blacklisted = c.status === 'rejected' || c.status === 'excluded'
  return (
    <DeleteButton
      kind="companies"
      label={t('data.deleteCompany')}
      title={t('data.deleteCompanyTitle', { name: c.name })}
      deletes={[t('data.deletes.company')]}
      keeps={[t('data.keeps.company', { n: props.linkedJobs })]}
      warning={blacklisted ? t('data.warn.companyBlacklist') : null}
      onDelete={() => window.api.companies.delete(c.id)}
    />
  )
}

/** "Delete job" in its details: the job with feedback, statuses, dates, brief and salary facts (Stage 3.9). */
export function DeleteJobButton(props: { job: JobRow }) {
  const { t } = useI18n()
  const j = props.job
  return (
    <DeleteButton
      kind="jobs"
      label={t('data.deleteJob')}
      title={t('data.deleteJobTitle', { title: j.title, company: j.company })}
      deletes={[t('data.deletes.job')]}
      keeps={[t('data.keeps.job')]}
      onDelete={() => window.api.jobs.delete(j.id)}
    />
  )
}
