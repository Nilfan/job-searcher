import { useRef, type KeyboardEvent } from 'react'
import { FieldInfo } from './FieldInfo'

export interface TabItem<T extends string> {
  id: T
  label: string
  /**
   * Plan 7.14: an explanation of the tab behind an (i) icon right of its label. It opens on hovering or focusing
   * the icon only, not the tab itself; the icon is named after the tab.
   */
  info?: string
}

/** DOM ids that tie a tab to its panel: the panel uses `tabPanelId`, and `aria-labelledby={tabId(...)}`. */
export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`
export const tabPanelId = (prefix: string, id: string) => `${prefix}-panel-${id}`

/**
 * Tabs of a whole page section (WAI-ARIA tabs): one Tab stop, arrow keys / Home / End move and select.
 * The panels are rendered by the page with `role="tabpanel"` and stay mounted, so switching keeps their state.
 */
export function Tabs<T extends string>(props: {
  /** Accessible name of the tab list. */
  label: string
  /** Prefix for the DOM ids of tabs and panels; unique on the page. */
  idPrefix: string
  tabs: TabItem<T>[]
  value: T
  onChange(id: T): void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(e: KeyboardEvent, index: number) {
    const last = props.tabs.length - 1
    const next =
      e.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null
    if (next === null) return
    e.preventDefault()
    props.onChange(props.tabs[next].id)
    refs.current[next]?.focus()
  }

  return (
    <div className="section-tabs" role="tablist" aria-label={props.label}>
      {props.tabs.map((tab, i) => {
        const selected = tab.id === props.value
        const button = (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            id={tabId(props.idPrefix, tab.id)}
            role="tab"
            type="button"
            aria-selected={selected}
            aria-controls={tabPanelId(props.idPrefix, tab.id)}
            tabIndex={selected ? 0 : -1}
            className={selected ? 'active' : undefined}
            onClick={() => props.onChange(tab.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {tab.label}
          </button>
        )
        if (!tab.info) return button
        return (
          <span key={tab.id} role="presentation" className="tab-with-info">
            {button}
            <FieldInfo field={tab.label} text={tab.info} />
          </span>
        )
      })}
    </div>
  )
}
