import { useState } from 'react'
import type { SalaryPlan } from '@contract/search/salary-constants'
import { useAiBusy } from '@/entities/ai-activity'
import { findModel, lowestEffort, suggestLightModel, useChatSettings, useModels } from '@/entities/codex-model'
import { planSalary, startSalary, useSalaryRun } from '@/entities/job'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'

/**
 * "Fill Expected Salary" for the selected jobs (Stage 7). Shows first which jobs will be researched and which are
 * skipped because their salary is already known, with the model and effort to use. Nothing runs before the user
 * confirms; with nothing to research the model is not called.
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
  const [error, setError] = useState<string | null>(null)
  const ref = useModalDialog(plan !== null)

  async function open() {
    setError(null)
    try {
      const next = await planSalary(props.ids)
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
    startSalary(ids, model || null, effort || null).catch((e: unknown) => setError(translateError(t, e)))
  }

  const current = findModel(models, model)
  const name = (x: { title: string; company: string }) => `${x.title} — ${x.company}`

  return (
    <>
      <button
        className="primary"
        disabled={run.running || props.ids.length === 0 || ai.blocked}
        title={ai.reason ?? (props.ids.length === 0 ? t('salaryFill.selectFirst') : undefined)}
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
            {plan.targets.length > 0 && (
              <>
                <h4>{t('salaryFill.willResearch', { n: plan.targets.length })}</h4>
                <ul className="fill-list small">
                  {plan.targets.map((x) => (
                    <li key={x.id}>{name(x)}</li>
                  ))}
                </ul>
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
