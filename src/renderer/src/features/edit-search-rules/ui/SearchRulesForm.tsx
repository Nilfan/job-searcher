import { HARD_RULE_LISTS, SOFT_CRITERIA_LISTS } from '@contract/search/request'
import type { CriteriaDraft, HardList, SoftList } from '@/entities/profile'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { CountryMultiSelect, FieldInfo } from '@/shared/ui'

/**
 * Hard rules (a role that breaks one is dropped) and soft preferences (ranking only) used by every search. Part of
 * the About me draft: saved by the page's one Save button (plan 7.6).
 */
export function SearchRulesForm(props: {
  value: CriteriaDraft
  onChange(next: CriteriaDraft): void
  /** Shown before the hard rules card: on About me, the interest areas right after the wishes (plan 7.5). */
  beforeHard?: React.ReactNode
}) {
  const { t } = useI18n()
  const form = props.value
  const setForm = props.onChange

  // Label and its (i) are siblings of the field, so the label still points at the textarea (plan 7.5).
  const listField = (group: 'hard' | 'soft', key: HardList | SoftList) => (
    <div className="field" key={key}>
      <div className="field-label">
        <label htmlFor={`rules-${key}`}>{t(`rules.${key}` as MessageKey)}</label>
        <FieldInfo field={t(`rules.${key}` as MessageKey)} text={t(`info.${key}` as MessageKey)} />
      </div>
      <textarea
        id={`rules-${key}`}
        rows={3}
        value={group === 'hard' ? form.hard[key as HardList] : form.soft[key as SoftList]}
        onChange={(e) =>
          setForm(
            group === 'hard'
              ? { ...form, hard: { ...form.hard, [key]: e.target.value } }
              : { ...form, soft: { ...form.soft, [key]: e.target.value } }
          )
        }
      />
    </div>
  )

  return (
    <>
      {props.beforeHard}
      <div className="card">
        <h3>{t('rules.hardTitle')}</h3>
        <p className="muted">{t('rules.hardHint')}</p>
        {HARD_RULE_LISTS.map((k) => listField('hard', k))}
        <CountryMultiSelect
          label={t('rules.excludedCompanyCountries')}
          info={t('info.excludedCompanyCountries')}
          value={form.excludedCompanyCountries}
          onChange={(excludedCompanyCountries) => setForm({ ...form, excludedCompanyCountries })}
          describedBy="excluded-countries-hint"
        />
        <p className="muted small" id="excluded-countries-hint">
          {t('rules.excludedCompanyCountriesHint')}
        </p>
      </div>

      <div className="card">
        <h3>{t('rules.softTitle')}</h3>
        <p className="muted">{t('rules.softHint')}</p>
        {SOFT_CRITERIA_LISTS.map((k) => listField('soft', k))}
      </div>
    </>
  )
}
