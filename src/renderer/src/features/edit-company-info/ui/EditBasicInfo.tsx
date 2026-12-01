import { useState } from 'react'
import { BASIC_FIELDS, DESCRIPTION_MAX, type BasicValues } from '@contract/search/company-info-constants'
import type { CompanyRecord } from '@contract/types'
import { setCompanyBasicInfo } from '@/entities/company'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'

const toForm = (c: CompanyRecord): Record<keyof BasicValues, string> => ({
  website: c.website ?? '',
  product: c.product ?? '',
  industry: c.industry ?? '',
  productType: c.productType ?? '',
  description: c.description ?? ''
})

/**
 * Edit the basic information by hand: fix what a lookup found, or give the official website of an ambiguous
 * name so the next fill finds the right company. The user's values are kept by later fills.
 */
export function EditBasicInfo(props: { company: CompanyRecord }) {
  const { t } = useI18n()
  const [values, setValues] = useState<Record<keyof BasicValues, string> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (!values)
    return (
      <button
        className="link"
        onClick={() => {
          setError(null)
          setValues(toForm(props.company))
        }}
      >
        {t('companies.editBasic')}
      </button>
    )

  async function save() {
    if (!values) return
    setSaving(true)
    setError(null)
    try {
      const before = toForm(props.company)
      const changed = Object.fromEntries(BASIC_FIELDS.filter((f) => values[f] !== before[f]).map((f) => [f, values[f]]))
      await setCompanyBasicInfo(props.company.id, changed)
      setValues(null)
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="basic-info-form"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {BASIC_FIELDS.map((f) => (
        <label key={f}>
          {t(`companies.field.${f}` as MessageKey)}
          {f === 'description' ? (
            <textarea
              rows={3}
              maxLength={DESCRIPTION_MAX}
              value={values[f]}
              onChange={(e) => setValues({ ...values, [f]: e.target.value })}
            />
          ) : (
            <input
              type={f === 'website' ? 'url' : 'text'}
              placeholder={f === 'website' ? 'https://' : undefined}
              value={values[f]}
              onChange={(e) => setValues({ ...values, [f]: e.target.value })}
            />
          )}
        </label>
      ))}
      <p className="muted small">{t('companies.editBasicHint')}</p>
      {error && <div className="error-box">{error}</div>}
      <div className="toolbar">
        <button type="submit" className="primary" disabled={saving}>
          {t('companies.save')}
        </button>
        <button type="button" onClick={() => setValues(null)}>
          {t('prefs.cancel')}
        </button>
      </div>
    </form>
  )
}
