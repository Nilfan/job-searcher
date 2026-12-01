import { useState } from 'react'
import type { PromptPreview } from '@contract/types'
import { cancelSearch, PromptDialog, promptMeta, useSearchRun } from '@/entities/search-run'
import { useI18n } from '@/shared/i18n'
import { useAiBusy } from '@/entities/ai-activity'

/**
 * Manual search in two steps: build the prompt and show it, then send exactly that prompt.
 * While any search runs, the button stops it instead. `onResult` gets null when a step starts, or the error.
 */
export function StartSearchButton(props: { canSearch: boolean; onResult(error: unknown): void }) {
  const { t, locale } = useI18n()
  const { running } = useSearchRun()
  /** Prompt waiting for confirmation. */
  const [preview, setPreview] = useState<PromptPreview | null>(null)
  const [preparing, setPreparing] = useState(false)

  /** Step 1: build the prompt and show it. Nothing is sent yet. */
  async function prepare() {
    props.onResult(null)
    setPreparing(true)
    try {
      setPreview(await window.api.search.preview())
    } catch (e) {
      // Cannot start (missing resume, not signed in, …).
      props.onResult(e)
    } finally {
      setPreparing(false)
    }
  }

  /** Step 2: send exactly the prompt that was shown. */
  async function confirm() {
    if (!preview) return
    const id = preview.id
    setPreview(null)
    try {
      await window.api.search.start(id)
    } catch (e) {
      props.onResult(e)
    }
  }

  const ai = useAiBusy('search')

  return (
    <>
      {running ? (
        <button onClick={cancelSearch}>{t('search.stop')}</button>
      ) : (
        <button
          className="primary big"
          disabled={!props.canSearch || preparing || ai.blocked}
          title={ai.reason}
          onClick={() => void prepare()}
        >
          {preparing ? t('prompt.preparing') : t('search.start')}
        </button>
      )}
      <PromptDialog
        open={preview !== null}
        title={t('prompt.confirmTitle')}
        prompt={preview?.prompt ?? ''}
        meta={preview ? promptMeta(t, locale, preview.prompt, preview.model, preview.schemaChars) : ''}
        onClose={() => setPreview(null)}
        onConfirm={() => void confirm()}
      />
    </>
  )
}
