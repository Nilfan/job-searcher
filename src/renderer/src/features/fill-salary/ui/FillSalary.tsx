import { useState } from 'react'
import type { SalaryPlan } from '@contract/search/salary-constants'
import { useAiBusy } from '@/entities/ai-activity'
import type { AiProvider } from '@contract/types'
import { claudeDefaults, useAccountOptions, useAiProvider } from '@/entities/ai-provider'
import { lowestEffort, suggestLightModel, useChatSettings, useModels } from '@/entities/codex-model'
import { planSalary, startSalary, useSalaryRun } from '@/entities/job'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { AccountModelSelect, ownClose, useModalDialog, type AccountChoice } from '@/shared/ui'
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
  const ai = useAiProvider()
  const accounts = useAccountOptions({ ready: signedIn, models })
  const { settings } = useChatSettings()
  const run = useSalaryRun()
  const busy = useAiBusy('salary')
  const [plan, setPlan] = useState<SalaryPlan | null>(null)
  /** Plan 8.2: the account of this task, with its own model and effort. */
  const [choice, setChoice] = useState<AccountChoice>({ provider: 'openai', model: null, effort: null })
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
      // The account selected in the menu, with a light model suggested for short lookups.
      setChoice({ provider: ai.provider ?? 'openai', ...lightFor(ai.provider ?? 'openai') })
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
    startSalary(ids, choice.model, choice.effort, refresh, choice.provider).catch((e: unknown) =>
      setError(translateError(t, e))
    )
  }

  /** A light model for short lookups: a mini/nano one for ChatGPT, Haiku at low effort for Claude. */
  function lightFor(provider: AiProvider) {
    if (provider === 'claude') return claudeDefaults('light', ai.claudeSettings)
    const m = suggestLightModel(models, settings.model)
    return { model: m?.slug ?? null, effort: lowestEffort(m) }
  }
  const chosenReady = accounts.find((a) => a.id === choice.provider)?.ready ?? false
  const name = (x: { title: string; company: string }) => `${x.title} — ${x.company}`
  const again = plan?.targets.filter((x) => x.known).length ?? 0
  /** Queued jobs with a known salary: the option only matters when there are some. */
  const known = again + (plan?.skipped.length ?? 0)

  return (
    <>
      <button
        className="primary"
        disabled={run.running || props.ids.length === 0 || busy.blocked}
        title={busy.reason ?? (props.ids.length === 0 ? t('salaryFill.queueFirst') : undefined)}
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
                <AccountModelSelect
                  variant="picker"
                  accounts={accounts}
                  value={choice}
                  onChange={setChoice}
                  defaultsFor={lightFor}
                />
                <span className="hint">{t('salaryFill.modelHint')}</span>
              </div>
            )}
            <div className="toolbar end">
              <button autoFocus onClick={() => setPlan(null)}>
                {t('prefs.cancel')}
              </button>
              <button
                className="primary"
                disabled={plan.targets.length === 0 || busy.blocked || !chosenReady}
                title={busy.reason}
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
