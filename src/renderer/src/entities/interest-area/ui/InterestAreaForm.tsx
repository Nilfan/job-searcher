import { useId, useState } from 'react'
import {
  MAX_AREA_DESCRIPTION_LENGTH,
  MAX_AREA_NAME_LENGTH,
  parseAreaExamples,
  type InterestAreaInput
} from '@contract/search/interest-areas'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * Name, optional description and examples of an interest area (Stage 4), for adding and for editing. Saves
 * without any model call; an empty name is not saved.
 */
export function InterestAreaForm(props: {
  initial?: InterestAreaInput
  submitLabel: string
  onSubmit: (input: InterestAreaInput) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useI18n()
  const id = useId()
  const [name, setName] = useState(props.initial?.name ?? '')
  const [description, setDescription] = useState(props.initial?.description ?? '')
  const [examples, setExamples] = useState((props.initial?.examples ?? []).join('\n'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = name.trim() === ''

  async function submit() {
    if (empty) return
    setBusy(true)
    setError(null)
    try {
      await props.onSubmit({ name, description, examples: parseAreaExamples(examples) })
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="interest-area-form"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.onCancel()
      }}
    >
      <label htmlFor={`${id}-name`}>{t('areas.form.name')}</label>
      <input
        id={`${id}-name`}
        value={name}
        maxLength={MAX_AREA_NAME_LENGTH}
        placeholder={t('areas.form.namePlaceholder')}
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />
      <label htmlFor={`${id}-description`}>
        {t('areas.form.description')} <span className="muted small">{t('areas.form.optional')}</span>
      </label>
      <textarea
        id={`${id}-description`}
        value={description}
        rows={2}
        maxLength={MAX_AREA_DESCRIPTION_LENGTH}
        placeholder={t('areas.form.descriptionPlaceholder')}
        onChange={(e) => setDescription(e.target.value)}
      />
      <label htmlFor={`${id}-examples`}>
        {t('areas.form.examples')} <span className="muted small">{t('areas.form.optional')}</span>
      </label>
      <textarea
        id={`${id}-examples`}
        value={examples}
        rows={2}
        placeholder={t('areas.form.examplesPlaceholder')}
        onChange={(e) => setExamples(e.target.value)}
      />
      <div className="toolbar">
        <span className="toolbar-gap" />
        <button type="button" onClick={props.onCancel}>
          {t('prefs.cancel')}
        </button>
        <button type="submit" className="primary" disabled={busy || empty}>
          {props.submitLabel}
        </button>
      </div>
      {error && <div className="error-box">{error}</div>}
    </form>
  )
}
