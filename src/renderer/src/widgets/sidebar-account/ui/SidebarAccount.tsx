import { useState } from 'react'
import { findModel, useChatSettings, useModels } from '@/entities/codex-model'
import { useSession } from '@/entities/session'
import { UsageLimitsPanel, useUsageLimits, WarningIcon, worstLevel } from '@/entities/usage-limits'
import { AuthPanel } from '@/features/auth'
import { ModelPicker } from '@/features/select-model'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { ChevronDownIcon } from '@/shared/ui'

const COLLAPSED_KEY = 'sidebarAccountCollapsed'

/**
 * Bottom of the menu, top to bottom: model and reasoning → plan usage → sign-in (at the very bottom).
 * The whole block collapses into one line: sign-in dot, model, usage warning.
 */
export function SidebarAccount() {
  const { t } = useI18n()
  const { auth, signedIn } = useSession()
  const { demoMode } = useAppInfo()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const usage = useUsageLimits()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')

  function toggle() {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      return !c
    })
  }

  const authState = auth?.state
  const dot = authState === 'signed_in' ? 'ok' : authState === 'logging_in' || !authState ? 'warn' : 'bad'
  const modelName = findModel(models, settings.model)?.displayName ?? t('models.default')
  const summary = signedIn ? modelName : t('account.notSignedIn')
  const level = worstLevel(usage.state)
  const showUsage = signedIn || demoMode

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
          <ChevronDownIcon />
        </span>
      </button>

      {!collapsed && (
        <div className="account-body">
          <ModelPicker />
          {showUsage && <UsageLimitsPanel {...usage} />}
          <AuthPanel />
        </div>
      )}
    </div>
  )
}
