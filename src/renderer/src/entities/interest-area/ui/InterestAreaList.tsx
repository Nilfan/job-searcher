import { useState } from 'react'
import type { InterestArea } from '@contract/search/interest-areas'
import { translateError, useI18n } from '@/shared/i18n'
import { InlineDeleteButton } from '@/shared/ui'
import { deleteInterestArea, setInterestAreaActive, updateInterestArea } from '../model/interestAreas'
import { InterestAreaForm } from './InterestAreaForm'

/**
 * The saved interest areas (Stage 4): on/off checkbox, Custom/Generated tag (and Edited for a generated area the
 * user changed), edit and two-step delete. Switched-off areas stay visible, dimmed, and are not used by the search.
 */
export function InterestAreaList({ areas }: { areas: InterestArea[] }) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  return (
    <>
      {error && <div className="error-box">{error}</div>}
      <ul className="interest-areas">
        {areas.map((area) => (
          <AreaItem key={area.id} area={area} run={run} />
        ))}
      </ul>
    </>
  )
}

function AreaItem({ area, run }: { area: InterestArea; run: (action: () => Promise<void>) => Promise<void> }) {
  const { t } = useI18n()
  const [editing, setEditing] = useState(false)
  const edited = area.origin === 'generated' && area.editedAt !== null

  return (
    <li className={`interest-area${area.active ? '' : ' off'}`}>
      <input
        type="checkbox"
        className="preference-toggle"
        checked={area.active}
        onChange={(e) => void run(() => setInterestAreaActive(area.id, e.target.checked))}
        aria-label={t('areas.useInSearch', { name: area.name })}
        title={t(area.active ? 'areas.onHint' : 'areas.offHint')}
      />
      <div className="preference-body">
        {editing ? (
          <InterestAreaForm
            initial={area}
            submitLabel={t('areas.save')}
            onSubmit={async (input) => {
              await updateInterestArea(area.id, input)
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <div className="preference-head">
              <b className="interest-area-name">{area.name}</b>
              <span className={`origin-tag ${area.origin}`} title={t(`areas.origin.${area.origin}Hint`)}>
                {t(`areas.origin.${area.origin}`)}
              </span>
              {edited && (
                <span className="origin-tag edited" title={t('areas.editedHint')}>
                  {t('areas.edited')}
                </span>
              )}
              <span className="preference-actions">
                <button className="link small" onClick={() => setEditing(true)}>
                  {t('prefs.edit')}
                </button>
                <InlineDeleteButton
                  title={area.name}
                  hint={t('areas.deleteHint')}
                  labels={{ delete: t('prefs.delete'), confirm: t('prefs.deleteConfirm'), cancel: t('prefs.cancel') }}
                  onDelete={() => run(() => deleteInterestArea(area.id))}
                />
              </span>
            </div>
            {area.description && <p className="preference-text">{area.description}</p>}
            {area.examples.length > 0 && (
              <p className="small muted interest-area-examples">
                {t('areas.examples')}: {area.examples.join(', ')}
              </p>
            )}
            {area.suggestion && <SuggestionDetails area={area} edited={edited} />}
          </>
        )}
      </div>
    </li>
  )
}

/** Why the model suggested a generated area, and its original wording once the user changed it. */
function SuggestionDetails({ area, edited }: { area: InterestArea; edited: boolean }) {
  const { t } = useI18n()
  const s = area.suggestion!
  return (
    <details className="interest-area-basis small">
      <summary>{t('areas.whySuggested')}</summary>
      {s.basis && <p>{s.basis}</p>}
      <p className="muted">{t('areas.hypothesis')}</p>
      {edited && (
        <p className="muted">
          {t('areas.original')}: <b>{s.name}</b>
          {s.examples.length > 0 && ` — ${s.examples.join(', ')}`}
        </p>
      )}
    </details>
  )
}
