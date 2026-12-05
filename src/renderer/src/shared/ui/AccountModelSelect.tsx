import type { AiProvider, ModelInfo } from '@contract/types'
import { useI18n } from '../i18n'

/** One AI account as the picker shows it. */
export interface AccountOption {
  id: AiProvider
  label: string
  /** Signed in and usable now; an account that is not ready cannot be chosen. */
  ready: boolean
  models: ModelInfo[]
  /** The "default" entry of its model list (e.g. "Codex default", "Claude default"). */
  defaultLabel: string
  /** Its own description of a model (e.g. translated), else the catalog's. */
  describe?: (model: ModelInfo) => string
}

export interface AccountChoice {
  provider: AiProvider
  model: string | null
  effort: string | null
}

/**
 * Plan 8.2: the shared control "account → model → reasoning level" for one AI task (search, company fill, salary,
 * resume summary). Each account shows only its own models and levels; switching the account takes that account's
 * defaults (`defaultsFor`), so a setting of one account never carries over to the other. The choice applies to this
 * task only; the account in the menu does not change.
 */
export function AccountModelSelect(props: {
  accounts: AccountOption[]
  value: AccountChoice
  onChange(next: AccountChoice): void
  /** The model and effort a newly chosen account starts with. */
  defaultsFor(provider: AiProvider): { model: string | null; effort: string | null }
  disabled?: boolean
  /** "field": the search dialog's form fields; "picker": the compact row of the other dialogs. */
  variant?: 'field' | 'picker'
}) {
  const { t } = useI18n()
  const { value, accounts } = props
  const account = accounts.find((a) => a.id === value.provider) ?? accounts[0]
  const model = account?.models.find((m) => m.slug === value.model)
  const cls = props.variant === 'picker' ? undefined : 'field'
  return (
    <>
      <label className={cls}>
        <span>{t('provider.account')}</span>
        <select
          value={value.provider}
          disabled={props.disabled}
          onChange={(e) => {
            const provider = e.target.value as AiProvider
            props.onChange({ provider, ...props.defaultsFor(provider) })
          }}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id} disabled={!a.ready && a.id !== value.provider}>
              {a.ready ? a.label : t('provider.notReadyOption', { name: a.label })}
            </option>
          ))}
        </select>
      </label>
      <label className={cls}>
        <span>{t('models.model')}</span>
        <select
          value={value.model ?? ''}
          disabled={props.disabled || !account || account.models.length === 0}
          onChange={(e) => props.onChange({ ...value, model: e.target.value || null, effort: null })}
        >
          <option value="">{account?.defaultLabel}</option>
          {account?.models.map((m) => (
            <option key={m.slug} value={m.slug} title={account.describe?.(m) ?? m.description}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className={cls}>
        <span>{t('models.effort')}</span>
        <select
          value={value.effort ?? ''}
          disabled={props.disabled || !model}
          onChange={(e) => props.onChange({ ...value, effort: e.target.value || null })}
        >
          <option value="">{t('models.effortDefault')}</option>
          {model?.efforts.map((x) => (
            <option key={x.effort} value={x.effort} title={x.description}>
              {x.effort}
            </option>
          ))}
        </select>
      </label>
      {account && !account.ready && (
        <small className="error" role="alert">
          {t('provider.chosenNotReady', { name: account.label })}
        </small>
      )}
    </>
  )
}
