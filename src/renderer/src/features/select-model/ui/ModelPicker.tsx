import type { ChatSettings, ModelInfo } from '@contract/types'
import { saveClaudeSettings, useAiProvider } from '@/entities/ai-provider'
import { findModel, saveChatSettings, useChatSettings, useModels } from '@/entities/codex-model'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * Model and reasoning level of the account chosen in the menu (plan 8.2): ChatGPT's catalog from Codex, or Claude's
 * models with their effort levels. Shown only when that account is ready. A change starts a new chat; the settings of
 * the other account are kept as they are.
 */
export function ModelPicker() {
  const { t } = useI18n()
  const { signedIn } = useSession()
  const { models: openaiModels, error } = useModels(signedIn)
  const { settings: openaiSettings } = useChatSettings()
  const { provider, claudeReady, claudeModels, claudeSettings } = useAiProvider()
  const claude = provider === 'claude'
  if (claude ? !claudeReady : !signedIn) return null
  if (!claude && error) return <div className="auth bad">{t('models.error', { detail: translateError(t, error) })}</div>

  const models: ModelInfo[] = claude ? claudeModels : openaiModels
  const settings: ChatSettings = claude ? claudeSettings : openaiSettings
  const save = (next: ChatSettings) => void (claude ? saveClaudeSettings(next) : saveChatSettings(next))
  const model = findModel(models, settings.model)
  const disabled = models.length === 0
  return (
    <div className="picker">
      <label>
        {t('models.model')}
        <select
          value={settings.model ?? ''}
          disabled={disabled}
          onChange={(e) => save({ model: e.target.value || null, reasoningEffort: null })}
        >
          <option value="">{claude ? t('models.claudeDefault') : t('models.default')}</option>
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
          onChange={(e) => save({ ...settings, reasoningEffort: e.target.value || null })}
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
      {model && (
        <span className="hint">
          {claude ? t(`claude.model.${model.slug as 'sonnet' | 'opus' | 'haiku' | 'fable'}`) : model.description}
        </span>
      )}
    </div>
  )
}
