import { useState, type KeyboardEvent } from 'react'
import { CURRENCIES, type Currency, type Preferences } from '@contract/search/request'
import { setProfile } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'

/** Countries, minimum salary, currency and free-form wishes used in the search prompt. */
export function PreferencesForm(props: { saved: Preferences }) {
  const { t } = useI18n()
  const [form, setForm] = useState<Preferences>(props.saved)
  const [countryInput, setCountryInput] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const dirty = JSON.stringify(form) !== JSON.stringify(props.saved)

  function addCountry() {
    const parts = countryInput
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
    if (parts.length) setForm({ ...form, countries: [...new Set([...form.countries, ...parts])] })
    setCountryInput('')
  }

  function onCountryKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addCountry()
    }
  }

  async function save() {
    setMessage(null)
    try {
      const next = await window.api.profile.savePreferences(form)
      setProfile(next)
      setForm(next.preferences)
      setMessage({ ok: true, text: t('profile.saved') })
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    }
  }

  return (
    <>
      <div className="card">
        <h3>{t('profile.preferences')}</h3>

        <label className="field">
          <span>{t('profile.countries')}</span>
          <div className="tags">
            {form.countries.map((c) => (
              <span key={c} className="chip">
                {c}
                <button
                  className="x"
                  aria-label={t('profile.removeCountry', { country: c })}
                  onClick={() => setForm({ ...form, countries: form.countries.filter((x) => x !== c) })}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              value={countryInput}
              onChange={(e) => setCountryInput(e.target.value)}
              onKeyDown={onCountryKey}
              onBlur={addCountry}
              placeholder={t('profile.addCountry')}
            />
          </div>
          <small className="muted">{t('profile.countriesHint')}</small>
        </label>

        <div className="row-fields">
          <label className="field">
            <span>{t('profile.salary')}</span>
            <input
              type="number"
              min={0}
              step={1000}
              value={form.minSalary ?? ''}
              onChange={(e) => setForm({ ...form, minSalary: e.target.value === '' ? null : Number(e.target.value) })}
              placeholder={t('profile.salaryPlaceholder')}
            />
          </label>
          <label className="field">
            <span>{t('profile.currency')}</span>
            <select
              required
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span>{t('profile.wishes')}</span>
          <textarea
            rows={8}
            value={form.wishes}
            onChange={(e) => setForm({ ...form, wishes: e.target.value })}
            placeholder={t('profile.wishesPlaceholder')}
          />
        </label>

        <div className="toolbar">
          <button className="primary" disabled={!dirty} onClick={() => void save()}>
            {t('profile.save')}
          </button>
          {dirty && (
            <button onClick={() => setForm(props.saved)} className="link">
              {t('profile.revert')}
            </button>
          )}
        </div>
      </div>

      {message && <div className={message.ok ? 'ok-box' : 'error-box'}>{message.text}</div>}
    </>
  )
}
