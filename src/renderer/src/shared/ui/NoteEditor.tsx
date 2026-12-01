import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'

/** A saved note: edit, then Save; an empty note is removed. `onSave` rejects to show its own error. */
export function NoteEditor(props: {
  value: string | null
  label: string
  placeholder?: string
  onSave(note: string | null): Promise<void>
}) {
  const { t } = useI18n()
  const [text, setText] = useState(props.value ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  // A change from elsewhere (another window, a reload) replaces the text unless it is being edited.
  const [base, setBase] = useState(props.value)
  useEffect(() => {
    if (props.value !== base) {
      if (text === (base ?? '')) setText(props.value ?? '')
      setBase(props.value)
    }
  }, [props.value, base, text])

  const dirty = text.trim() !== (props.value ?? '')

  async function save() {
    setSaving(true)
    setSaved(false)
    try {
      await props.onSave(text.trim() || null)
      setSaved(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <label className="field note-editor">
      <span>{props.label}</span>
      <textarea
        rows={3}
        value={text}
        placeholder={props.placeholder}
        onChange={(e) => {
          setText(e.target.value)
          setSaved(false)
        }}
      />
      <div className="toolbar">
        <button disabled={!dirty || saving} onClick={() => void save().catch(() => {})}>
          {t('note.save')}
        </button>
        {dirty && (
          <button className="link" onClick={() => setText(props.value ?? '')}>
            {t('profile.revert')}
          </button>
        )}
        {saved && !dirty && <span className="muted small">{t('note.saved')}</span>}
      </div>
    </label>
  )
}
