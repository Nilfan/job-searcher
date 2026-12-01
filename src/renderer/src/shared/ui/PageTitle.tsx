import { useId } from 'react'
import { InfoIcon } from './icons'

/**
 * Page heading with its description behind an info icon: the text shows as a tooltip on hover or keyboard
 * focus, so the page keeps its space. Screen readers get it as the button's description.
 */
export function PageTitle(props: { title: string; info?: string; infoLabel?: string; children?: React.ReactNode }) {
  const id = useId()
  return (
    <div className="page-title">
      <h2>{props.title}</h2>
      {props.info && (
        <span className="info-tip">
          <button type="button" className="icon" aria-label={props.infoLabel ?? props.title} aria-describedby={id}>
            <InfoIcon />
          </button>
          <span role="tooltip" id={id} className="info-tip-text">
            {props.info}
          </span>
        </span>
      )}
      {props.children}
    </div>
  )
}
