import { useEffect, useId, useRef, useState } from 'react'
import type { PreferenceProfile } from '@contract/types'
import { useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { InfoIcon } from '@/shared/ui'

/**
 * Info button with the build details of a profile: when it was built, from how many records, which model, and
 * how many records were left out by the size limit. Opens on click (and shows on hover); Escape or a click
 * outside closes it.
 */
export function ProfileInfo({ profile }: { profile: PreferenceProfile }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const id = useId()
  const c = profile.content

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const lines = [
    t('prefs.builtLine', { date: formatDateTime(profile.createdAt, locale), n: c.recordCount }),
    profile.model && t('prefs.builtModel', { model: profile.model }),
    c.truncated > 0 && t('prefs.truncated', { n: c.truncated })
  ].filter(Boolean)

  return (
    <span className="profile-info" ref={box}>
      <button
        className="icon"
        aria-label={t('prefs.info')}
        title={open ? undefined : lines.join('\n')}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((x) => !x)}
      >
        <InfoIcon />
      </button>
      {open && (
        <div className="profile-info-popover small" id={id} role="tooltip">
          {lines.map((line, n) => (
            <div key={n}>{line}</div>
          ))}
        </div>
      )}
    </span>
  )
}
