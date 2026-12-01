import { useId, useState } from 'react'
import {
  MAX_CUSTOM_PREFERENCE_LENGTH,
  PREFERENCE_DIRECTIONS,
  type PreferenceDirection
} from '@contract/search/preference-constants'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * Text and direction of the user's own preference (Stage 3.7), for adding and for editing. Saves without any
 * model call; an empty text is not saved.
 */
export function CustomPreferenceForm(props: {
  initialText?: string
  initialDirection?: PreferenceDirection
  submitLabel: string
  onSubmit: (text: string, direction: PreferenceDirection) => Promise<void>
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const name = useId()
  const [text, setText] = useState(props.initialText ?? '')
  const [direction, setDirection] = useState<PreferenceDirection>(props.initialDirection ?? 'more')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = text.trim() === ''

  async function submit() {
    if (empty) return
    setBusy(true)
    setError(null)
    try {
      await props.onSubmit(text, direction)
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="custom-preference-form"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <textarea
        value={text}
        rows={2}
        maxLength={MAX_CUSTOM_PREFERENCE_LENGTH}
        placeholder={t('prefs.custom.placeholder')}
        aria-label={t('prefs.custom.text')}
        onChange={(e) => setText(e.target.value)}
        autoFocus={props.initialText !== undefined}
      />
      <div className="toolbar">
        <span role="radiogroup" aria-label={t('prefs.custom.direction')} className="direction-choice">
          {PREFERENCE_DIRECTIONS.map((d) => (
            <label key={d} className="checkbox">
              <input type="radio" name={name} checked={direction === d} onChange={() => setDirection(d)} />
              {t(`prefs.direction.${d}`)}
            </label>
          ))}
        </span>
        <span className="toolbar-gap" />
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            {t('prefs.cancel')}
          </button>
        )}
        <button type="submit" className="primary" disabled={busy || empty}>
          {props.submitLabel}
        </button>
      </div>
      {error && <div className="error-box">{error}</div>}
    </form>
  )
}
