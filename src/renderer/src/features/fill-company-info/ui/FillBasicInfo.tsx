import { useState } from 'react'
import type { FillPlan } from '@contract/search/company-info-constants'
import type { ModelInfo } from '@contract/types'
import { findModel, useChatSettings, useModels } from '@/entities/codex-model'
import { planCompanyFill, startCompanyFill, useCompanyFill } from '@/entities/company'
import { useSession } from '@/entities/session'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'
import { useAiBusy } from '@/entities/ai-activity'

const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']

/**
 * A light model from the catalog by its name (mini, nano, lite, …), else the app's model. Only a suggestion:
 * the user sees it and can change it; no model name is fixed in the code.
 */
function suggestModel(models: ModelInfo[], appModel: string | null): ModelInfo | undefined {
  return (
    models.find((m) => /\b(mini|nano|lite|light|small|fast)\b/i.test(`${m.slug} ${m.displayName}`)) ??
    findModel(models, appModel) ??
    models[0]
  )
}

/** The lowest reasoning effort the model offers. */
function lowestEffort(model: ModelInfo | undefined): string | null {
  if (!model?.efforts.length) return null
  return [...model.efforts].sort((a, b) => rank(a.effort) - rank(b.effort))[0].effort
}
const rank = (e: string) => (EFFORT_ORDER.includes(e) ? EFFORT_ORDER.indexOf(e) : EFFORT_ORDER.length)

/**
 * "Fill Basic Information" for the selected companies. Shows first which companies will be researched (and
 * which fields they miss) and which are skipped as complete, with the model and effort to use. Nothing runs
 * before the user confirms; with nothing to fill the model is not called.
 */
export function FillBasicInfo(props: { ids: number[]; onStarted?(): void }) {
  const { t } = useI18n()
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const run = useCompanyFill()
  const ai = useAiBusy('company_info')
  const [plan, setPlan] = useState<FillPlan | null>(null)
  const [model, setModel] = useState<string>('')
  const [effort, setEffort] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  /** "Update existing information": off on every new opening. */
  const [update, setUpdate] = useState(false)
  const ref = useModalDialog(plan !== null)

  async function open() {
    setError(null)
    setUpdate(false)
    try {
      const next = await planCompanyFill(props.ids, false)
      const m = suggestModel(models, settings.model)
      setModel(m?.slug ?? '')
      setEffort(lowestEffort(m) ?? '')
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
    startCompanyFill(ids, model || null, effort || null, updateExisting).catch((e: unknown) =>
      setError(translateError(t, e))
    )
  }

  const current = findModel(models, model)
  const field = (f: string) => t(`companies.field.${f}` as MessageKey)

  return (
    <>
      <button
        className="primary"
        disabled={run.running || props.ids.length === 0 || ai.blocked}
        title={ai.reason ?? (props.ids.length === 0 ? t('fill.selectFirst') : undefined)}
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
                <span className="hint">{t('fill.modelHint')}</span>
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
                {t('fill.start', { n: plan.targets.length })}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
