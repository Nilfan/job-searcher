import type { AuthStatus, ChatSettings, ModelInfo } from '../../../shared/types'
import { useI18n } from '../i18n'

export function AuthPanel(props: {
  status: AuthStatus | null
  loginUrl: string | null
  onLogin(): void
  onCancel(): void
  onLogout(): void
}) {
  const { t } = useI18n()
  const { status, loginUrl } = props
  if (!status) return <div className="auth">{t('auth.checking')}</div>
  switch (status.state) {
    case 'signed_in':
      return (
        <div className="auth ok">
          <span>{t('auth.signedIn')}</span>
          <small>{status.version}</small>
          <button onClick={props.onLogout}>{t('auth.signOut')}</button>
        </div>
      )
    case 'logging_in':
      return (
        <div className="auth warn">
          <span>{t('auth.waiting')}</span>
          {loginUrl && (
            <a href={loginUrl} target="_blank" rel="noreferrer">
              {t('auth.openPage')}
            </a>
          )}
          <button onClick={props.onCancel}>{t('auth.cancel')}</button>
        </div>
      )
    case 'rejected':
      return (
        <div className="auth bad">
          <span>{t('auth.rejected', { mode: status.mode === 'api_key' ? t('auth.apiKeyMode') : status.detail })}</span>
          <button onClick={props.onLogout}>{t('auth.signOut')}</button>
        </div>
      )
    case 'signed_out':
      return (
        <div className="auth bad">
          <span>{t('auth.signedOut')}</span>
          <button className="primary" onClick={props.onLogin}>
            {t('auth.signIn')}
          </button>
        </div>
      )
    case 'error':
      return <div className="auth bad">{t('auth.error', { detail: status.detail })}</div>
  }
}

export function ModelPicker(props: {
  models: ModelInfo[]
  settings: ChatSettings
  disabled: boolean
  onChange(s: ChatSettings): void
}) {
  const { t } = useI18n()
  const { models, settings } = props
  const model = models.find((m) => m.slug === settings.model)
  return (
    <div className="picker">
      <label>
        {t('models.model')}
        <select
          value={settings.model ?? ''}
          disabled={props.disabled}
          onChange={(e) => props.onChange({ model: e.target.value || null, reasoningEffort: null })}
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
          disabled={props.disabled || !model}
          onChange={(e) => props.onChange({ ...settings, reasoningEffort: e.target.value || null })}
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
