import { useState } from 'react'

/** Delete with a second click to confirm ("Yes, delete" / "Cancel"), inline, without a dialog. */
export function InlineDeleteButton(props: {
  /** What is deleted, for the confirm button's accessible name. */
  title: string
  hint: string
  labels: { delete: string; confirm: string; cancel: string }
  onDelete: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const { labels } = props
  if (!confirming)
    return (
      <button className="link small" title={props.hint} onClick={() => setConfirming(true)}>
        {labels.delete}
      </button>
    )
  return (
    <span className="preference-confirm small">
      <button
        className="link small danger-text"
        onClick={() => void props.onDelete()}
        aria-label={`${labels.confirm}: ${props.title}`}
        autoFocus
      >
        {labels.confirm}
      </button>
      <button className="link small" onClick={() => setConfirming(false)}>
        {labels.cancel}
      </button>
    </span>
  )
}
