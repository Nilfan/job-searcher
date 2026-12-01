import { cancelLogin, login, logout, useSession } from '@/entities/session'
import { useI18n } from '@/shared/i18n'

/** Sign-in state with the matching action: sign in with ChatGPT, cancel, or sign out. */
export function AuthPanel() {
  const { t } = useI18n()
  const { auth: status, loginUrl } = useSession()
  const onLogout = () => void logout()
  if (!status) return <div className="auth">{t('auth.checking')}</div>
  switch (status.state) {
    case 'signed_in':
      return (
        <div className="auth ok">
          <span>{t('auth.signedIn')}</span>
          <small>{status.version}</small>
          <button onClick={onLogout}>{t('auth.signOut')}</button>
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
          <button onClick={cancelLogin}>{t('auth.cancel')}</button>
        </div>
      )
    case 'rejected':
      return (
        <div className="auth bad">
          <span>{t('auth.rejected', { mode: status.mode === 'api_key' ? t('auth.apiKeyMode') : status.detail })}</span>
          <button onClick={onLogout}>{t('auth.signOut')}</button>
        </div>
      )
    case 'signed_out':
      return (
        <div className="auth bad">
          <span>{t('auth.signedOut')}</span>
          <button className="primary" onClick={() => void login()}>
            {t('auth.signIn')}
          </button>
        </div>
      )
    case 'error':
      return <div className="auth bad">{t('auth.error', { detail: status.detail })}</div>
  }
}
