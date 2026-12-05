import { cancelClaudeLogin, checkClaude, loginClaude, setClaudeConnected, useAiProvider } from '@/entities/ai-provider'
import { useI18n } from '@/shared/i18n'

/**
 * Plan 8.2: the user's Claude Code and its sign-in. "Check" runs `claude --version` and `claude auth status` (no model
 * request, no plan usage). "Sign in" starts the official browser sign-in, `claude auth login`, on the user's click; the
 * app never sees credentials. "Disconnect" only stops this app from using Claude: the Claude Code sign-in stays, so
 * the Claude app and other tools keep working.
 */
export function ClaudeAccountPanel() {
  const { t } = useI18n()
  const { claude, checking, loginUrl } = useAiProvider()
  const check = (
    <button onClick={() => void checkClaude()} disabled={checking} title={t('claude.checkHint')}>
      {checking ? t('claude.checking') : t('claude.check')}
    </button>
  )
  const signIn = (
    <button className="primary" onClick={() => void loginClaude()} title={t('claude.signInHint')}>
      {t('claude.signIn')}
    </button>
  )
  if (!claude) return <div className="auth">{t('claude.checking')}</div>
  switch (claude.state) {
    case 'signed_in':
      return (
        <div className="auth ok claude-account">
          <span>
            {t('claude.signedIn', {
              plan: claude.subscription ? claude.subscription.toUpperCase() : t('claude.planUnknown')
            })}
          </span>
          <small>{claude.version ? t('claude.version', { v: claude.version }) : ''}</small>
          {check}
          <button
            className="link small"
            onClick={() => void setClaudeConnected(false)}
            title={t('claude.disconnectHint')}
          >
            {t('claude.disconnect')}
          </button>
        </div>
      )
    case 'logging_in':
      return (
        <div className="auth warn claude-account">
          <span>{t('claude.waiting')}</span>
          {loginUrl && (
            <a href={loginUrl} target="_blank" rel="noreferrer">
              {t('auth.openPage')}
            </a>
          )}
          <button onClick={cancelClaudeLogin}>{t('auth.cancel')}</button>
        </div>
      )
    case 'disconnected':
      return (
        <div className="auth bad claude-account">
          <span>{t('claude.disconnected')}</span>
          <button className="primary" onClick={() => void setClaudeConnected(true)}>
            {t('claude.connect')}
          </button>
        </div>
      )
    case 'signed_out':
      return (
        <div className="auth bad claude-account">
          <span>{t('claude.signedOut')}</span>
          <small>{t('claude.howToSignIn')}</small>
          {signIn}
          {check}
        </div>
      )
    case 'rejected':
      return (
        <div className="auth bad claude-account">
          <span>{t('claude.rejected', { method: claude.authMethod ?? claude.apiProvider ?? '?' })}</span>
          <small>{t('claude.howToSignIn')}</small>
          {check}
        </div>
      )
    case 'not_found':
      return (
        <div className="auth bad claude-account">
          <span>{t('claude.notFound')}</span>
          {check}
        </div>
      )
    case 'error':
      return (
        <div className="auth bad claude-account">
          <span>{t('claude.error', { detail: claude.detail })}</span>
          {check}
        </div>
      )
  }
}
