import { useState } from 'react'
import { BLOCKED_BY, type DataPart } from '@contract/data'
import { useAiActivity } from '@/entities/ai-activity'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { ConfirmDialog } from '@/shared/ui'
import { clearData, refreshDataSummary, useDataSummary } from '../model/data'
import { describePart } from './describe'

/**
 * A button that clears one part of the data after a confirmation with counts (Stage 3.9). Disabled when there is
 * nothing to clear, or while a ChatGPT task that touches the part runs (the tooltip says which). "Erase all data"
 * also asks to type a word.
 */
export function ClearDataButton(props: { part: DataPart; label?: string; className?: string }) {
  const { t } = useI18n()
  const summary = useDataSummary()
  const activity = useAiActivity()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { part } = props

  const running = activity && BLOCKED_BY[part].includes(activity.kind) ? activity.kind : null
  const info = summary ? describePart(part, summary, t) : null
  const label = props.label ?? t(`data.clear.${part}` as MessageKey)

  async function show() {
    setError(null)
    await refreshDataSummary()
    setOpen(true)
  }

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await clearData(part)
      setOpen(false)
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className={props.className ?? 'danger-outline'}
        disabled={!info || info.empty || running !== null}
        title={
          running ? t('data.busy', { what: t(`ai.kind.${running}`) }) : info?.empty ? t('data.nothing') : undefined
        }
        onClick={() => void show()}
      >
        {label}
      </button>
      {info && (
        <ConfirmDialog
          open={open}
          title={`${label}?`}
          deletes={info.deletes}
          keeps={info.keeps}
          warning={info.warning}
          irreversible={t('data.irreversible')}
          confirmLabel={t(part === 'all' ? 'data.confirmAll' : 'data.confirm')}
          cancelLabel={t('prefs.cancel')}
          word={
            part === 'all'
              ? { value: t('data.word'), prompt: t('data.wordPrompt', { word: t('data.word') }) }
              : undefined
          }
          error={error}
          busy={busy}
          onConfirm={() => void confirm()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
