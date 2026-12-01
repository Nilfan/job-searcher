import type { WindowLevel } from '../model/levels'

export function WarningIcon(props: { title: string; level: WindowLevel }) {
  return (
    <span className={`limit-warning ${props.level}`} title={props.title} aria-label={props.title} role="img">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M8 1.5 15 14H1L8 1.5Z" fill="currentColor" />
        <path d="M8 6v4" stroke="var(--warning-ink)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="8" cy="12" r="0.9" fill="var(--warning-ink)" />
      </svg>
    </span>
  )
}
