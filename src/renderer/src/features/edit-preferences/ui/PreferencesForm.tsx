import type { Currency, Preferences } from '@contract/search/request'
import { WISHES_MAX_CHARS } from '@contract/types'
import { CurrencyOptions, SalaryApprox } from '@/entities/currency'
import type { DraftErrors } from '@/entities/profile'
import { useI18n } from '@/shared/i18n'
import { CountryMultiSelect, FieldInfo } from '@/shared/ui'

/**
 * Countries, minimum salary, currency and free-form wishes used in the search prompt. Part of the About me draft:
 * saved by the page's one Save button (plan 7.6). Content only: the page puts it in a collapsible block (plan 7.10).
 */
export function PreferencesForm(props: { value: Preferences; onChange(next: Preferences): void; errors: DraftErrors }) {
  const { t } = useI18n()
  const form = props.value
  const setForm = props.onChange
  const fieldError = (field: 'minSalary' | 'currency', id: string) => {
    const error = props.errors[field]
    return error ? (
      <small className="field-error" id={id}>
        {t(error.key, error.params)}
      </small>
    ) : null
  }

  return (
    <>
      <CountryMultiSelect
        label={t('profile.countries')}
        info={t('info.countries')}
        value={form.countries}
        onChange={(countries) => setForm({ ...form, countries })}
        describedBy="profile-countries-hint"
      />
      <small className="muted" id="profile-countries-hint">
        {t('profile.countriesHint')}
      </small>

      <div className="row-fields">
        <div className="field">
          <div className="field-label">
            <label htmlFor="profile-salary">{t('profile.salary')}</label>
            <FieldInfo field={t('profile.salary')} text={t('info.salary')} />
          </div>
          <input
            id="profile-salary"
            type="number"
            min={0}
            step={1000}
            value={form.minSalary ?? ''}
            onChange={(e) => setForm({ ...form, minSalary: e.target.value === '' ? null : Number(e.target.value) })}
            placeholder={t('profile.salaryPlaceholder')}
            aria-invalid={props.errors.minSalary ? true : undefined}
            aria-describedby={[props.errors.minSalary ? 'profile-salary-error' : '', 'profile-salary-approx']
              .filter(Boolean)
              .join(' ')}
          />
          {fieldError('minSalary', 'profile-salary-error')}
          <SalaryApprox amount={form.minSalary} currency={form.currency} id="profile-salary-approx" />
        </div>
        <div className="field">
          <div className="field-label">
            <label htmlFor="profile-currency">{t('profile.currency')}</label>
            <FieldInfo field={t('profile.currency')} text={t('info.currency')} />
          </div>
          <select
            id="profile-currency"
            required
            value={form.currency}
            onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
            aria-invalid={props.errors.currency ? true : undefined}
            aria-describedby={props.errors.currency ? 'profile-currency-error' : undefined}
          >
            <CurrencyOptions value={form.currency} />
          </select>
          {fieldError('currency', 'profile-currency-error')}
        </div>
      </div>

      <div className="field">
        <div className="field-label">
          <label htmlFor="profile-wishes">{t('profile.wishes')}</label>
          <FieldInfo field={t('profile.wishes')} text={t('info.wishes')} />
        </div>
        <textarea
          id="profile-wishes"
          rows={8}
          maxLength={WISHES_MAX_CHARS}
          value={form.wishes}
          onChange={(e) => setForm({ ...form, wishes: e.target.value })}
          placeholder={t('profile.wishesPlaceholder')}
        />
      </div>
    </>
  )
}
