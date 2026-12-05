import { useState } from 'react'
import { useAiProvider } from '@/entities/ai-provider'
import { findModel, useChatSettings, useModels } from '@/entities/codex-model'
import { useSession } from '@/entities/session'
import { useClaudeLimits, UsageLimitsPanel, useUsageLimits, WarningIcon, worstLevel } from '@/entities/usage-limits'
import { AuthPanel } from '@/features/auth'
import { ModelPicker } from '@/features/select-model'
import { ClaudeAccountPanel, ProviderSwitch } from '@/features/switch-provider'
import { useAppInfo } from '@/shared/config'
import { useI18n } from '@/shared/i18n'
import { ChevronDownIcon } from '@/shared/ui'

const COLLAPSED_KEY = 'sidebarAccountCollapsed'

/**
 * Bottom of the menu. Plan 8.2: the account switch on top, then only the chosen account's part — its model and
 * reasoning, its plan usage (only when that account reports it) and its sign-in. The whole block collapses into one
 * line: the chosen account's dot, its name and model, its usage warning.
 */
export function SidebarAccount() {
  const { t } = useI18n()
  const { auth, signedIn } = useSession()
  const { demoMode } = useAppInfo()
  const { models } = useModels(signedIn)
  const { settings } = useChatSettings()
  const usage = useUsageLimits()
  const { provider, claudeReady, claudeModels, claudeSettings } = useAiProvider()
  const claude = provider === 'claude'
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')

  function toggle() {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      return !c
    })
  }

  const authState = auth?.state
  const dot = claude
    ? claudeReady
      ? 'ok'
      : 'bad'
    : authState === 'signed_in'
      ? 'ok'
      : authState === 'logging_in' || !authState
        ? 'warn'
        : 'bad'
  const modelName = claude
    ? (findModel(claudeModels, claudeSettings.model)?.displayName ?? t('models.claudeDefault'))
    : (findModel(models, settings.model)?.displayName ?? t('models.default'))
  const ready = claude ? claudeReady : signedIn
  const summary = `${t(claude ? 'provider.claude' : 'provider.openai')} · ${ready ? modelName : t('account.notSignedIn')}`
  const claudeLimits = useClaudeLimits()
  // Each account's own limits; Claude's only once an answer reported them (nothing else is shown for it).
  const level = worstLevel(claude ? claudeLimits : usage.state)
  const showUsage = claude ? claudeReady && claudeLimits?.state === 'ok' : signedIn || demoMode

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
          <ProviderSwitch />
          <ModelPicker />
          {claude ? (
            <>
              {showUsage && <UsageLimitsPanel state={claudeLimits} loading={false} provider="claude" />}
              <ClaudeAccountPanel />
            </>
          ) : (
            <>
              {showUsage && <UsageLimitsPanel {...usage} />}
              <AuthPanel />
            </>
          )}
        </div>
      )}
    </div>
  )
}
