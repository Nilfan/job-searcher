import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

/**
 * Shows a search prompt. With `onConfirm` it asks before a manual search is sent;
 * without it, it is a read-only view (e.g. the prompt of the last run).
 */
export function PromptDialog(props: {
  open: boolean
  title: string
  prompt: string
  meta: string
  onClose(): void
  onConfirm?(): void
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (props.open && !dialog.open) {
      setCopied(false)
      dialog.showModal()
    }
    if (!props.open && dialog.open) dialog.close()
  }, [props.open])

  async function copy() {
    await navigator.clipboard.writeText(props.prompt)
    setCopied(true)
  }

  return (
    <dialog ref={ref} className="prompt-dialog" onClose={props.onClose} onCancel={props.onClose}>
      <div className="prompt-head">
        <h3>{props.title}</h3>
        <span className="muted small">{props.meta}</span>
      </div>
      <pre className="prompt-text">{props.prompt}</pre>
      <div className="toolbar end">
        <button onClick={() => void copy()}>{copied ? t('prompt.copied') : t('prompt.copy')}</button>
        <button onClick={props.onClose}>{props.onConfirm ? t('prompt.cancel') : t('settings.close')}</button>
        {props.onConfirm && (
          <button className="primary" onClick={props.onConfirm} autoFocus>
            {t('prompt.confirm')}
          </button>
        )}
      </div>
    </dialog>
  )
}
