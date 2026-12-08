import type { JobImportResult } from '@contract/search/job-import-constants'
import { focusJob } from '@/entities/job'
import { useI18n, type MessageKey } from '@/shared/i18n'

/**
 * Plan 4.8: what a finished import by URL that needs attention says, in the notification center: nothing added (not
 * one posting, or the page could not be read, with the model's reason and why the official API did not help), or a
 * job added or updated with its mismatches and a way to open it. Long texts wrap; nothing is shown as raw JSON.
 */
export function JobImportMessage(props: { result: JobImportResult; onOpenJob?(): void }) {
  const { t } = useI18n()
  const r = props.result
  if (!('jobId' in r))
    return (
      <div className="notice-body">
        <p>
          <b>{t(r.status === 'not_a_job' ? 'jobImport.notAJob' : 'jobImport.unavailable')}</b>{' '}
          {t('jobImport.nothingSaved')}
        </p>
        {r.reason && <p>{t('jobImport.modelSaid', { text: r.reason })}</p>}
        {r.source && (
          <p>
            {t('jobImport.ashbyFailed', {
              reason: t(`jobImport.source.${r.source.problem}` as MessageKey, { detail: r.source.detail })
            })}
          </p>
        )}
        {r.status === 'unavailable' && <p className="muted">{t('jobImport.notClosed')}</p>}
        {r.notes && <p className="muted">{t('jobImport.notes', { text: r.notes })}</p>}
      </div>
    )
  return (
    <div className="notice-body">
      <p>
        {t(r.status === 'added' ? 'jobImport.added' : 'jobImport.updated', {
          title: r.title,
          company: r.company,
          tab: t(`jobImport.tab.${r.tab}` as MessageKey)
        })}
      </p>
      {r.via === 'ashby_api' && <p>{t('jobImport.viaAshby')}</p>}
      <p>{t('jobImport.issues')}</p>
      <ul>
        {r.issues.map((issue, i) => (
          <li key={i}>
            {t(`jobImport.issue.${issue.kind}` as MessageKey, {
              detail: issue.kind === 'blacklisted' ? t(`companyStatus.${issue.detail}` as MessageKey) : issue.detail
            })}
          </li>
        ))}
      </ul>
      {r.notes && <p className="muted">{t('jobImport.notes', { text: r.notes })}</p>}
      <button
        className="link"
        onClick={() => {
          focusJob(r.jobId)
          props.onOpenJob?.()
        }}
      >
        {t('jobImport.openJob')}
      </button>
    </div>
  )
}
