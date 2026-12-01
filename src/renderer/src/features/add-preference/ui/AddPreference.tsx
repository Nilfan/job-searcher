import { useState } from 'react'
import { MAX_PREFERENCES } from '@contract/search/preference-constants'
import type { PreferenceState } from '@contract/types'
import { addCustomPreference, CustomPreferenceForm } from '@/entities/preference-profile'
import { useI18n } from '@/shared/i18n'

/**
 * "Add my preference" (Stage 3.7): the user writes a preference and saves it without any model call and without
 * needing rated records. When the profile already has MAX_PREFERENCES entries (switched-off ones count), explains
 * that one has to be deleted first.
 */
export function AddPreference({ state }: { state: PreferenceState }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const full = state.items.length >= MAX_PREFERENCES

  if (full)
    return (
      <p className="muted small" role="note">
        {t('prefs.custom.full', { max: MAX_PREFERENCES })}
      </p>
    )
  if (!open)
    return (
      <div className="toolbar">
        <button onClick={() => setOpen(true)}>{t('prefs.custom.add')}</button>
      </div>
    )
  return (
    <div className="add-preference">
      <CustomPreferenceForm
        submitLabel={t('prefs.custom.save')}
        onSubmit={async (text, direction) => {
          await addCustomPreference(state.kind, text, direction)
          setOpen(false)
        }}
        onCancel={() => setOpen(false)}
      />
      <p className="muted small">{t('prefs.custom.hint')}</p>
    </div>
  )
}
