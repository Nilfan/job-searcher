import { ROLE_RULE_LISTS } from '@contract/search/request'
import type { CriteriaDraft, HardList } from '@/entities/profile'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { CountryMultiSelect, FieldInfo } from '@/shared/ui'

interface Props {
  value: CriteriaDraft
  onChange(next: CriteriaDraft): void
  /** Prefix of the field ids, so the same fields can be on About me and in the search dialog. */
  idPrefix?: string
}

/** One list rule as a textarea (one item per line); the label and its (i) are siblings of the field (plan 7.5). */
function ListField({ value, onChange, idPrefix = 'rules', list }: Props & { list: HardList }) {
  const { t } = useI18n()
  const id = `${idPrefix}-${list}`
  const label = t(`rules.${list}` as MessageKey)
  return (
    <div className="field">
      <div className="field-label">
        <label htmlFor={id}>{label}</label>
        <FieldInfo field={label} text={t(`info.${list}` as MessageKey)} />
      </div>
      <textarea
        id={id}
        rows={3}
        value={value.hard[list]}
        onChange={(e) => onChange({ ...value, hard: { ...value.hard, [list]: e.target.value } })}
      />
    </div>
  )
}

/**
 * "Role search rules" (plan 7.10): what a role must be — target roles (a required match when set), stack, seniority,
 * role type and product domain. Required conditions, separate from stars and from the soft influence of wishes,
 * interest areas and preferences. Part of the About me draft: saved by the page's one Save (plan 7.6).
 */
export function RoleRulesFields(props: Props) {
  const { t } = useI18n()
  return (
    <>
      <p className="muted small">{t('rules.roleHint')}</p>
      {ROLE_RULE_LISTS.map((list) => (
        <ListField key={list} {...props} list={list} />
      ))}
    </>
  )
}

/** Company restrictions (plan 7.10): employers excluded by a confirmed link to a country. Not a property of the role. */
export function CompanyRestrictionsFields({ value, onChange, idPrefix = 'rules' }: Props) {
  const { t } = useI18n()
  return (
    <>
      <CountryMultiSelect
        label={t('rules.excludedCompanyCountries')}
        info={t('info.excludedCompanyCountries')}
        value={value.excludedCompanyCountries}
        onChange={(excludedCompanyCountries) => onChange({ ...value, excludedCompanyCountries })}
        describedBy={`${idPrefix}-excluded-countries-hint`}
      />
      <p className="muted small" id={`${idPrefix}-excluded-countries-hint`}>
        {t('rules.excludedCompanyCountriesHint')}
      </p>
    </>
  )
}

/** What the search must never claim on the candidate's behalf (plan 7.10: shown with the resume). */
export function MustNotClaimField(props: Props) {
  return <ListField {...props} list="mustNotClaim" />
}

/** Every rule in one form (the search dialog): role rules, then company restrictions, then claims never made. */
export function SearchRulesForm(props: Props) {
  const { t } = useI18n()
  return (
    <>
      <h4 className="rules-group">{t('rules.roleTitle')}</h4>
      <RoleRulesFields {...props} />
      <h4 className="rules-group">{t('rules.companyTitle')}</h4>
      <CompanyRestrictionsFields {...props} />
      <h4 className="rules-group">{t('rules.claimsTitle')}</h4>
      <MustNotClaimField {...props} />
    </>
  )
}
