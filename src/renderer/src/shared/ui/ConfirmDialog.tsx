import { useState, type ReactNode } from 'react'
import { useModalDialog } from './useModalDialog'

/**
 * Confirmation of a destructive action (Stage 3.9): what is deleted, what stays, that it cannot be undone. Focus
 * starts on Cancel; the confirm button is the danger one. With `word`, the user has to type it first.
 */
export function ConfirmDialog(props: {
  open: boolean
  title: string
  /** What is deleted, one line each (with counts). */
  deletes: string[]
  /** What stays. */
  keeps: string[]
  /** Extra warning shown in a box (e.g. the blacklist goes too). */
  warning?: string | null
  irreversible: string
  confirmLabel: string
  cancelLabel: string
  /** Typed confirmation for the biggest actions. */
  word?: { value: string; prompt: string }
  error?: string | null
  busy?: boolean
  onConfirm(): void
  onClose(): void
  children?: ReactNode
}) {
  const [typed, setTyped] = useState('')
  const ref = useModalDialog(props.open, () => setTyped(''))
  const wordOk = !props.word || typed.trim().toLowerCase() === props.word.value.toLowerCase()

  return (
    <dialog ref={ref} className="settings confirm-dialog" onClose={props.onClose} onCancel={props.onClose}>
      <h3>{props.title}</h3>
      {props.warning && <div className="warn-box">{props.warning}</div>}
      <ul className="confirm-list">
        {props.deletes.map((line, n) => (
          <li key={n}>{line}</li>
        ))}
      </ul>
      {props.keeps.length > 0 && (
        <ul className="confirm-list muted small">
          {props.keeps.map((line, n) => (
            <li key={n}>{line}</li>
          ))}
        </ul>
      )}
      {props.children}
      <p className="small">{props.irreversible}</p>
      {props.word && (
        <label className="field">
          <span className="small">{props.word.prompt}</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      )}
      {props.error && <div className="error-box">{props.error}</div>}
      <div className="toolbar end">
        <button autoFocus onClick={props.onClose}>
          {props.cancelLabel}
        </button>
        <button className="danger" disabled={props.busy || !wordOk} onClick={props.onConfirm}>
          {props.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
