import { useState, type FormEvent } from 'react'
import type { CompanyRecord } from '@contract/types'
import { addCompany } from '@/entities/company'
import { translateError, useI18n } from '@/shared/i18n'

/** Adds a company by its name only. No website needed; nothing is looked up on the web. */
export function AddCompanyForm(props: { onAdded?(company: CompanyRecord): void }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const added = await addCompany(name)
      if (added) props.onAdded?.(added)
      setName('')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="add-company" onSubmit={(e) => void submit(e)}>
      <label className="field inline">
        <span>{t('companies.addLabel')}</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('companies.addPlaceholder')}
          title={t('companies.addHint')}
        />
      </label>
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {t('companies.add')}
      </button>
      <small className="muted">{t('companies.addHint')}</small>
      {error ? <div className="error-box">{translateError(t, error)}</div> : null}
    </form>
  )
}
