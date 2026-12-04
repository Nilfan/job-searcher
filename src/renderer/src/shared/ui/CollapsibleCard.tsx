import type { ReactNode } from 'react'
import { ChevronDownIcon } from './icons'

/**
 * A card whose body can be collapsed (plan 7.10). The title is a button with `aria-expanded`; the short description
 * next to it stays visible when the card is closed. The body stays mounted while closed (only hidden), so drafts and
 * typing state inside it survive toggling, and toggling never saves anything.
 */
export function CollapsibleCard(props: {
  id: string
  title: string
  description: string
  open: boolean
  onToggle(open: boolean): void
  /** Shown after the title (a count, an "unsaved" mark). */
  badge?: ReactNode
  children: ReactNode
}) {
  const bodyId = `${props.id}-body`
  return (
    <section className={`card collapsible${props.open ? ' open' : ''}`} id={props.id}>
      <div className="collapsible-head">
        <h3>
          <button
            type="button"
            className="collapsible-toggle"
            aria-expanded={props.open}
            aria-controls={bodyId}
            onClick={() => props.onToggle(!props.open)}
          >
            <span className="collapsible-chevron" aria-hidden="true">
              <ChevronDownIcon />
            </span>
            <span>{props.title}</span>
          </button>
          {props.badge}
        </h3>
        <p className="muted small collapsible-desc">{props.description}</p>
      </div>
      <div id={bodyId} className="collapsible-body" hidden={!props.open}>
        {props.children}
      </div>
    </section>
  )
}
