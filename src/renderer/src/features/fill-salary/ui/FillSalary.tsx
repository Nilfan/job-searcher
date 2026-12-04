import { useState } from 'react'
import type { SalaryPlan } from '@contract/search/salary-constants'
import { useAiBusy } from '@/entities/ai-activity'
import { findModel, lowestEffort, suggestLightModel, useChatSettings, useModels } from '@/entities/codex-model'
import { planSalary, startSalary, useSalaryRun } from '@/entities/job'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'
import { clearSalaryQueue } from '../model/queue'

/**
 * "Fill Expected Salary" for the queued jobs (Stage 7, plan 7.14). Shows first which jobs will be researched and
 * which are skipped because their salary is already known, with the model and effort to use. An option (off by
 * default) looks up known salaries again. Nothing runs before the user confirms; with nothing to research the model
 * is not called. Jobs sent to research leave the queue; skipped ones stay in it.
 */
export function FillSalary(props: { ids: number[] }) {
  const { t } = useI18n()
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const run = useSalaryRun()
  const ai = useAiBusy('salary')
  const [plan, setPlan] = useState<SalaryPlan | null>(null)
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  /** Plan 7.14: also look up the queued jobs whose salary is already known. Off each time the dialog opens. */
  const [refresh, setRefresh] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useModalDialog(plan !== null)

  async function replan(on: boolean) {
    setRefresh(on)
    try {
      setPlan(await planSalary(props.ids, on))
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  async function open() {
    setError(null)
    setRefresh(false)
    try {
      const next = await planSalary(props.ids, false)
      const m = suggestLightModel(models, settings.model)
      setModel(m?.slug ?? '')
      setEffort(lowestEffort(m) ?? '')
      setPlan(next)
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  function start() {
    if (!plan) return
    const ids = plan.targets.map((x) => x.id)
    setPlan(null)
    clearSalaryQueue(ids)
    startSalary(ids, model || null, effort || null, refresh).catch((e: unknown) => setError(translateError(t, e)))
  }

  const current = findModel(models, model)
  const name = (x: { title: string; company: string }) => `${x.title} — ${x.company}`
  const again = plan?.targets.filter((x) => x.known).length ?? 0
  /** Queued jobs with a known salary: the option only matters when there are some. */
  const known = again + (plan?.skipped.length ?? 0)

  return (
    <>
      <button
        className="primary"
        disabled={run.running || props.ids.length === 0 || ai.blocked}
        title={ai.reason ?? (props.ids.length === 0 ? t('salaryFill.queueFirst') : undefined)}
        onClick={() => void open()}
      >
        {t('salaryFill.button')}
      </button>
      {error && <span className="error small">{error}</span>}
      <dialog ref={ref} className="settings confirm-dialog fill-dialog" onClose={ownClose(() => setPlan(null))}>
        <h3>{t('salaryFill.title')}</h3>
        {plan && (
          <>
            <p className="small">{t('salaryFill.what')}</p>
            <label className="checkbox">
              <input type="checkbox" checked={refresh} onChange={(e) => void replan(e.target.checked)} />
              {t('salaryFill.refresh')}
            </label>
            <p className="hint">
              {known > 0 ? t('salaryFill.refreshHint', { n: known }) : t('salaryFill.refreshNone')}
            </p>
            {plan.targets.length > 0 && (
              <>
                <h4>{t('salaryFill.willResearch', { n: plan.targets.length })}</h4>
                <ul className="fill-list small">
                  {plan.targets.map((x) => (
                    <li key={x.id}>
                      {name(x)}
                      {x.known && (
                        <>
                          {' '}
                          <span className="badge warn">{t('salaryFill.again')}</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                {again > 0 && <p className="muted small">{t('salaryFill.againHint')}</p>}
              </>
            )}
            {plan.skipped.length > 0 && (
              <>
                <h4>{t('salaryFill.willSkip', { n: plan.skipped.length })}</h4>
                <p className="muted small">
                  {plan.skipped.map(name).join('; ')}. {t('salaryFill.skipHint')}
                </p>
              </>
            )}
            {plan.targets.length === 0 ? (
              <div className="warn-box">{t('salaryFill.nothing')}</div>
            ) : (
              <div className="picker fill-model">
                <label>
                  {t('models.model')}
                  <select
                    value={model}
                    disabled={models.length === 0}
                    onChange={(e) => {
                      setModel(e.target.value)
                      setEffort(lowestEffort(findModel(models, e.target.value)) ?? '')
                    }}
                  >
                    <option value="">{t('models.default')}</option>
                    {models.map((m) => (
                      <option key={m.slug} value={m.slug} title={m.description}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('models.effort')}
                  <select value={effort} disabled={!current} onChange={(e) => setEffort(e.target.value)}>
                    <option value="">{t('models.effortDefault')}</option>
                    {current?.efforts.map((e) => (
                      <option key={e.effort} value={e.effort} title={e.description}>
                        {e.effort}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="hint">{t('salaryFill.modelHint')}</span>
              </div>
            )}
            <div className="toolbar end">
              <button autoFocus onClick={() => setPlan(null)}>
                {t('prefs.cancel')}
              </button>
              <button
                className="primary"
                disabled={plan.targets.length === 0 || ai.blocked}
                title={ai.reason}
                onClick={start}
              >
                {t('salaryFill.start', { n: plan.targets.length })}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
