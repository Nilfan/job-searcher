import { useEffect, useState, type KeyboardEvent } from 'react'
import { CURRENCIES, type Currency, type Preferences } from '../../../shared/search/request'
import type { ProfileData } from '../../../shared/types'
import { ResumeCard } from '../components/ResumeCard'
import { translateError, useI18n } from '../i18n'

export function ProfileSection() {
  const { t, locale } = useI18n()
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [form, setForm] = useState<Preferences | null>(null)
  const [countryInput, setCountryInput] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void window.api.profile.get().then((p) => {
      setProfile(p)
      setForm(p.preferences)
    })
  }, [])

  if (!profile || !form) return <div className="section">{t('profile.loading')}</div>

  const dirty = JSON.stringify(form) !== JSON.stringify(profile.preferences)

  function addCountry() {
    const parts = countryInput
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
    if (parts.length && form) setForm({ ...form, countries: [...new Set([...form.countries, ...parts])] })
    setCountryInput('')
  }

  function onCountryKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addCountry()
    }
  }

  async function save() {
    if (!form) return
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
    <div className="section">
      <h2>{t('profile.title')}</h2>

      <ResumeCard resume={profile.resume} onChange={setProfile} />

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
            <button onClick={() => setForm(profile.preferences)} className="link">
              {t('profile.revert')}
            </button>
          )}
        </div>
      </div>

      {message && <div className={message.ok ? 'ok-box' : 'error-box'}>{message.text}</div>}
    </div>
  )
}
