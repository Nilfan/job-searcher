import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { InfoIcon } from './icons'

/**
 * A small (i) right of a field's label with a short explanation (plan 7.5): what the field sets and how it affects
 * the search. The text shows on hover and on keyboard focus; a click pins it open (for touch and for reading), and
 * Escape or a click outside closes it. It is a button of its own next to the label, never inside a <label>, so a
 * click on the label still goes to the field. Screen readers get the text as the button's description.
 */
export function FieldInfo(props: { field: string; text: ReactNode }) {
  const { t } = useI18n()
  const id = useId()
  const box = useRef<HTMLSpanElement>(null)
  /** Pinned by a click. */
  const [pinned, setPinned] = useState(false)
  /** Hidden by Escape while hovered or focused, until the pointer or the focus leaves. */
  const [dismissed, setDismissed] = useState(false)
  /** Opens to the left of the icon when there is no room on the right (an icon near the window's edge). */
  const [alignEnd, setAlignEnd] = useState(false)
  const place = () => {
    const r = box.current?.getBoundingClientRect()
    if (r) setAlignEnd(r.left + 360 > window.innerWidth - 16)
  }

  useEffect(() => {
    if (!pinned) return
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setPinned(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [pinned])

  return (
    <span
      ref={box}
      className={`info-tip field-info${pinned ? ' pinned' : ''}${dismissed ? ' dismissed' : ''}${alignEnd ? ' align-end' : ''}`}
      onMouseEnter={place}
      onFocus={place}
      onMouseLeave={() => setDismissed(false)}
      onBlur={() => {
        setDismissed(false)
        setPinned(false)
      }}
    >
      <button
        type="button"
        className="icon"
        aria-label={t('fieldInfo.label', { field: props.field })}
        aria-describedby={id}
        aria-expanded={pinned}
        onClick={() => {
          setDismissed(false)
          setPinned((p) => !p)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setPinned(false)
            setDismissed(true)
          }
        }}
      >
        <InfoIcon />
      </button>
      <span role="tooltip" id={id} className="info-tip-text">
        {props.text}
      </span>
    </span>
  )
}
