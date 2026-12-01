import { useState } from 'react'
import { useI18n, type Translate } from '@/shared/i18n'
import { useModalDialog } from '@/shared/ui'

/** "12,345 characters · schema 3,210 characters · model gpt-5" under a prompt. */
export function promptMeta(t: Translate, locale: string, prompt: string, model: string | null, schemaChars?: number) {
  return [
    t('prompt.chars', { n: prompt.length.toLocaleString(locale) }),
    schemaChars !== undefined && t('prompt.schema', { n: schemaChars.toLocaleString(locale) }),
    t('prompt.model', { model: model ?? t('models.default') })
  ]
    .filter(Boolean)
    .join(' · ')
}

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
  const [copied, setCopied] = useState(false)
  const ref = useModalDialog(props.open, () => setCopied(false))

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
