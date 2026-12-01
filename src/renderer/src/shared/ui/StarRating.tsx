import { useRef, type KeyboardEvent } from 'react'
import { ratingFromKey } from './ratingKeys'

/**
 * Stars as an accessible radio group: one tab stop, arrows/digits to choose, Delete to clear,
 * and a visible "clear" button. `labels[i]` describes value i + 1 (used for aria-label and tooltip).
 */
export function StarRating(props: {
  value: number | null
  max: number
  /** Accessible name of the whole group, e.g. "Interest in this company". */
  label: string
  /** One label per value, e.g. "3 — interested". */
  labels: string[]
  clearLabel: string
  /** "Not rated" text read by screen readers when value is null. */
  emptyLabel: string
  disabled?: boolean
  onChange(value: number | null): void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const values = Array.from({ length: props.max }, (_, i) => i + 1)
  // Roving tab stop: the chosen star, or the first one when nothing is chosen.
  const focusable = props.value ?? 1

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const next = ratingFromKey(props.value, e.key, props.max)
    if (next === undefined) return
    e.preventDefault()
    if (next !== props.value) props.onChange(next)
    refs.current[(next ?? 1) - 1]?.focus()
  }

  return (
    <span className="stars-wrap">
      <span
        role="radiogroup"
        aria-label={props.label}
        aria-description={props.value === null ? props.emptyLabel : undefined}
        className={`stars${props.value === null ? ' empty' : ''}`}
        onKeyDown={props.disabled ? undefined : onKey}
      >
        {values.map((v) => (
          <button
            key={v}
            ref={(el) => {
              refs.current[v - 1] = el
            }}
            type="button"
            role="radio"
            aria-checked={props.value === v}
            aria-label={props.labels[v - 1]}
            title={props.labels[v - 1]}
            tabIndex={v === focusable ? 0 : -1}
            disabled={props.disabled}
            className={props.value !== null && v <= props.value ? 'star on' : 'star'}
            onClick={() => props.onChange(v)}
          >
            ★
          </button>
        ))}
      </span>
      {props.value !== null && (
        <button
          type="button"
          className="stars-clear"
          aria-label={props.clearLabel}
          title={props.clearLabel}
          disabled={props.disabled}
          onClick={() => props.onChange(null)}
        >
          ×
        </button>
      )}
    </span>
  )
}
