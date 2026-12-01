import type { ChatSettings } from '@contract/types'
import { findModel, saveChatSettings, useChatSettings, useModels } from '@/entities/codex-model'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'

/** Model and reasoning level for Codex; shown only when signed in. Changing them starts a new chat. */
export function ModelPicker() {
  const { t } = useI18n()
  const { signedIn } = useSession()
  const { models, error } = useModels(signedIn)
  const { settings } = useChatSettings()
  if (!signedIn) return null
  if (error) return <div className="auth bad">{t('models.error', { detail: translateError(t, error) })}</div>

  const model = findModel(models, settings.model)
  const disabled = models.length === 0
  const onChange = (next: ChatSettings) => void saveChatSettings(next)
  return (
    <div className="picker">
      <label>
        {t('models.model')}
        <select
          value={settings.model ?? ''}
          disabled={disabled}
          onChange={(e) => onChange({ model: e.target.value || null, reasoningEffort: null })}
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
        <select
          value={settings.reasoningEffort ?? ''}
          disabled={disabled || !model}
          onChange={(e) => onChange({ ...settings, reasoningEffort: e.target.value || null })}
        >
          <option value="">
            {model?.defaultEffort
              ? t('models.effortDefaultWith', { effort: model.defaultEffort })
              : t('models.effortDefault')}
          </option>
          {model?.efforts.map((e) => (
            <option key={e.effort} value={e.effort} title={e.description}>
              {e.effort}
            </option>
          ))}
        </select>
      </label>
      {model && <span className="hint">{model.description}</span>}
    </div>
  )
}
