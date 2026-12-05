import { useState } from 'react'
import type { FillPlan } from '@contract/search/company-info-constants'
import type { AiProvider } from '@contract/types'
import { claudeDefaults, useAccountOptions, useAiProvider } from '@/entities/ai-provider'
import { lowestEffort, suggestLightModel, useChatSettings, useModels } from '@/entities/codex-model'
import { planCompanyFill, startCompanyFill, useCompanyFill } from '@/entities/company'
import { useSession } from '@/entities/session'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { AccountModelSelect, ownClose, useModalDialog, type AccountChoice } from '@/shared/ui'
import { useAiBusy } from '@/entities/ai-activity'

/**
 * "Fill Basic Information" for the selected companies. Shows first which companies will be researched (and
 * which fields they miss) and which are skipped as complete, with the model and effort to use. Nothing runs
 * before the user confirms; with nothing to fill the model is not called.
 */
export function FillBasicInfo(props: { ids: number[]; onStarted?(): void }) {
  const { t } = useI18n()
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const ai = useAiProvider()
  const accounts = useAccountOptions({ ready: signedIn, models })
  const { settings } = useChatSettings()
  const run = useCompanyFill()
  const busy = useAiBusy('company_info')
  const [plan, setPlan] = useState<FillPlan | null>(null)
  /** Plan 8.2: the account of this task, with its own model and effort. */
  const [choice, setChoice] = useState<AccountChoice>({ provider: 'openai', model: null, effort: null })
  const [error, setError] = useState<string | null>(null)
  /** "Update existing information": off on every new opening. */
  const [update, setUpdate] = useState(false)
  const ref = useModalDialog(plan !== null)

  async function open() {
    setError(null)
    setUpdate(false)
    try {
      const next = await planCompanyFill(props.ids, false)
      // The account selected in the menu, with a light model suggested for short lookups.
      setChoice({ provider: ai.provider ?? 'openai', ...lightFor(ai.provider ?? 'openai') })
      setPlan(next)
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  /** Recounts what will be researched and skipped for the new mode, in the same dialog. */
  async function toggleUpdate(on: boolean) {
    setUpdate(on)
    try {
      setPlan(await planCompanyFill(props.ids, on))
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  function start() {
    if (!plan) return
    const ids = plan.targets.map((x) => x.id)
    const updateExisting = plan.updateExisting
    setPlan(null)
    props.onStarted?.()
    startCompanyFill(ids, choice.model, choice.effort, updateExisting, choice.provider).catch((e: unknown) =>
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
  const field = (f: string) => t(`companies.field.${f}` as MessageKey)

  return (
    <>
      <button
        className="primary"
        disabled={run.running || props.ids.length === 0 || busy.blocked}
        title={busy.reason ?? (props.ids.length === 0 ? t('fill.selectFirst') : undefined)}
        onClick={() => void open()}
      >
        {t('fill.button')}
      </button>
      {error && <span className="error small">{error}</span>}
      <dialog ref={ref} className="settings confirm-dialog fill-dialog" onClose={ownClose(() => setPlan(null))}>
        <h3>{t('fill.title')}</h3>
        {plan && (
          <>
            <p className="small">{t('fill.what')}</p>
            <label className="checkbox block fill-update">
              <input type="checkbox" checked={update} onChange={(e) => void toggleUpdate(e.target.checked)} />
              <span>
                {t('fill.update')}
                <span className="muted small fill-update-hint">{t('fill.updateHint')}</span>
              </span>
            </label>
            {plan.targets.length > 0 && (
              <>
                <h4>{t(plan.updateExisting ? 'fill.willResearch' : 'fill.willFill', { n: plan.targets.length })}</h4>
                <ul className="fill-list small">
                  {plan.targets.map((x) => (
                    <li key={x.id}>
                      <b>{x.name}</b>
                      <span className="muted">
                        {' '}
                        —{' '}
                        {x.missing.length
                          ? t('fill.missing', { fields: x.missing.map(field).join(', ') })
                          : t('fill.willUpdate')}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {plan.skipped.length > 0 && (
              <>
                <h4>{t('fill.willSkip', { n: plan.skipped.length })}</h4>
                <p className="muted small">{plan.skipped.map((x) => x.name).join(', ')}</p>
              </>
            )}
            {plan.targets.length === 0 ? (
              <div className="warn-box">{t('fill.nothing')}</div>
            ) : (
              <div className="picker fill-model">
                <AccountModelSelect
                  variant="picker"
                  accounts={accounts}
                  value={choice}
                  onChange={setChoice}
                  defaultsFor={lightFor}
                />
                <span className="hint">{t('fill.modelHint')}</span>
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
                {t('fill.start', { n: plan.targets.length })}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
