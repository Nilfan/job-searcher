import { useState } from 'react'
import { addInterestArea, InterestAreaForm } from '@/entities/interest-area'
import { useI18n } from '@/shared/i18n'

/**
 * "Add my own area" (Stage 4): name, optional description and examples, saved switched on. No model call and no
 * ratings needed, so it works before anything else is set up.
 */
export function AddInterestArea() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)

  if (!open)
    return (
      <div className="toolbar">
        <button onClick={() => setOpen(true)}>{t('areas.add')}</button>
      </div>
    )
  return (
    <div className="add-preference">
      <InterestAreaForm
        submitLabel={t('areas.save')}
        onSubmit={async (input) => {
          await addInterestArea(input)
          setOpen(false)
        }}
        onCancel={() => setOpen(false)}
      />
    </div>
  )
}
