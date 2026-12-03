import { useId, useState, type ReactNode } from 'react'
import { ownClose, useModalDialog } from './useModalDialog'

/**
 * The shared confirmation dialog (Stage 3.9, generalized in plan 7.7): title, an optional description or lists of
 * what is deleted and what stays, confirm and cancel labels, destructive or normal look, a running state and an
 * error. Focus starts on Cancel. Escape and a click on the backdrop are Cancel; while `busy` the dialog cannot be
 * dismissed and the confirm button cannot be pressed again. With `word`, the user has to type it first.
 */
export function ConfirmDialog(props: {
  open: boolean
  title: string
  /** Free text under the title, e.g. the record the action applies to. */
  description?: ReactNode
  /** What is deleted, one line each (with counts). */
  deletes?: string[]
  /** What stays. */
  keeps?: string[]
  /** Extra warning shown in a box (e.g. the blacklist goes too). */
  warning?: string | null
  /** "This cannot be undone" or similar; left out when it does not apply. */
  irreversible?: string
  confirmLabel: string
  /** Shown on the confirm button while `busy`. */
  busyLabel?: string
  cancelLabel: string
  /** Red confirm button (default); false for a normal primary action. */
  destructive?: boolean
  /** Typed confirmation for the biggest actions. */
  word?: { value: string; prompt: string }
  error?: string | null
  busy?: boolean
  onConfirm(): void
  onClose(): void
  children?: ReactNode
}) {
  const [typed, setTyped] = useState('')
  const titleId = useId()
  const ref = useModalDialog(props.open, { onOpen: () => setTyped(''), busy: props.busy })
  const wordOk = !props.word || typed.trim().toLowerCase() === props.word.value.toLowerCase()
  const destructive = props.destructive !== false

  return (
    <dialog ref={ref} className="settings confirm-dialog" aria-labelledby={titleId} onClose={ownClose(props.onClose)}>
      <h3 id={titleId}>{props.title}</h3>
      {props.warning && <div className="warn-box">{props.warning}</div>}
      {props.description && <div className="confirm-description">{props.description}</div>}
      {props.deletes && props.deletes.length > 0 && (
        <ul className="confirm-list">
          {props.deletes.map((line, n) => (
            <li key={n}>{line}</li>
          ))}
        </ul>
      )}
      {props.keeps && props.keeps.length > 0 && (
        <ul className="confirm-list muted small">
          {props.keeps.map((line, n) => (
            <li key={n}>{line}</li>
          ))}
        </ul>
      )}
      {props.children}
      {props.irreversible && <p className="small">{props.irreversible}</p>}
      {props.word && (
        <label className="field">
          <span className="small">{props.word.prompt}</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      )}
      {props.error && (
        <div className="error-box" role="alert">
          {props.error}
        </div>
      )}
      <div className="toolbar end">
        <button autoFocus disabled={props.busy} onClick={props.onClose}>
          {props.cancelLabel}
        </button>
        <button
          className={destructive ? 'danger' : 'primary'}
          disabled={props.busy || !wordOk}
          aria-busy={props.busy || undefined}
          onClick={props.onConfirm}
        >
          {props.busy && props.busyLabel ? props.busyLabel : props.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
