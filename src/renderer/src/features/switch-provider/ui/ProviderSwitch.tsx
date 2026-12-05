import { AI_PROVIDERS, type AiProvider } from '@contract/types'
import { setProvider, useAiProvider } from '@/entities/ai-provider'
import { useSession } from '@/entities/session'
import { useI18n } from '@/shared/i18n'

/**
 * Plan 8.2: the AI account the app uses — search, chat and every other AI task — unless a task's own dialog picks
 * another for that task. Both stay signed in; switching sends nothing, needs no new sign-in and never moves a task
 * that is already running. Each option shows whether its account is ready.
 */
export function ProviderSwitch() {
  const { t } = useI18n()
  const { provider, claude, claudeReady } = useAiProvider()
  const { signedIn } = useSession()
  const ready: Record<AiProvider, boolean> = { openai: signedIn, claude: claudeReady }
  // Grey-yellow while Claude's first check runs; green when the account is ready; red otherwise.
  const dot = (p: AiProvider) => (ready[p] ? 'ok' : p === 'claude' && claude === null ? 'warn' : 'bad')
  return (
    <div className="provider-switch" role="radiogroup" aria-label={t('provider.label')}>
      <span className="provider-switch-label">{t('provider.label')}</span>
      <div className="provider-options">
        {AI_PROVIDERS.map((p) => (
          <label key={p} className={`provider-option${provider === p ? ' active' : ''}`}>
            <input
              type="radio"
              name="ai-provider"
              checked={provider === p}
              onChange={() => void setProvider(p)}
              aria-describedby={`provider-${p}-state`}
            />
            <span className={`status-dot ${dot(p)}`} aria-hidden="true" />
            <span>{t(`provider.${p}`)}</span>
            <span className="visually-hidden" id={`provider-${p}-state`}>
              {ready[p] ? t('provider.ready') : t('provider.notReady')}
            </span>
          </label>
        ))}
      </div>
      <small className="muted">{t('provider.scope')}</small>
    </div>
  )
}
