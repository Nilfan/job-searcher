import { useState } from 'react'
import type { AuthStatus, ChatSettings, ModelInfo } from '../../../shared/types'
import { useI18n } from '../i18n'
import { AuthPanel, ModelPicker } from './AuthPanel'
import { UsageLimitsPanel, useUsageLimits, WarningIcon, worstLevel } from './UsageLimitsPanel'

const COLLAPSED_KEY = 'sidebarAccountCollapsed'

/**
 * Bottom of the menu, top to bottom: model and reasoning → plan usage → sign-in (at the very bottom).
 * The whole block collapses into one line: sign-in dot, model, usage warning.
 */
export function SidebarAccount(props: {
  auth: AuthStatus | null
  loginUrl: string | null
  onLogin(): void
  onCancel(): void
  onLogout(): void
  signedIn: boolean
  demoMode: boolean
  models: ModelInfo[]
  modelsError: string | null
  settings: ChatSettings
  onSettings(next: ChatSettings): void
}) {
  const { t } = useI18n()
  const usage = useUsageLimits()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')

  function toggle() {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      return !c
    })
  }

  const authState = props.auth?.state
  const dot = authState === 'signed_in' ? 'ok' : authState === 'logging_in' || !authState ? 'warn' : 'bad'
  const modelName = props.models.find((m) => m.slug === props.settings.model)?.displayName ?? t('models.default')
  const summary = props.signedIn ? modelName : t('account.notSignedIn')
  const level = worstLevel(usage.state)
  const showUsage = props.signedIn || props.demoMode

  return (
    <div className={`sidebar-account ${collapsed ? 'collapsed' : ''}`}>
      <button className="account-toggle" onClick={toggle} aria-expanded={!collapsed} title={t('account.toggle')}>
        <span className={`status-dot ${dot}`} aria-hidden="true" />
        <span className="account-summary">{summary}</span>
        {showUsage && level && level !== 'ok' && (
          <WarningIcon
            level={level}
            title={level === 'exhausted' ? t('account.usageExhausted') : t('account.usageLow')}
          />
        )}
        <span className="chevron" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="18" height="18">
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {!collapsed && (
        <div className="account-body">
          {props.signedIn &&
            (props.modelsError ? (
              <div className="auth bad">{t('models.error', { detail: props.modelsError })}</div>
            ) : (
              <ModelPicker
                models={props.models}
                settings={props.settings}
                disabled={props.models.length === 0}
                onChange={props.onSettings}
              />
            ))}
          {showUsage && <UsageLimitsPanel {...usage} />}
          <AuthPanel
            status={props.auth}
            loginUrl={props.loginUrl}
            onLogin={props.onLogin}
            onCancel={props.onCancel}
            onLogout={props.onLogout}
          />
        </div>
      )}
    </div>
  )
}
