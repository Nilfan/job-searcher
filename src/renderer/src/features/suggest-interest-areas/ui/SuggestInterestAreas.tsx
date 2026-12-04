import { useState } from 'react'
import { MAX_AREA_SUGGESTIONS, interestAreaKey } from '@contract/search/interest-areas'
import { useAiBusy } from '@/entities/ai-activity'
import {
  cancelAreaSuggestions,
  dismissAreaSuggestions,
  pickAreaSuggestions,
  suggestInterestAreas,
  useAreaSuggestions
} from '@/entities/interest-area'
import { translateError, useI18n } from '@/shared/i18n'

/**
 * "Suggest areas from my experience" (plan 4.2–4.3). Runs only on click, with web access off, from the stored
 * resume, wishes and target roles. Each suggestion has its own "Add to interests" button (plan 7.10): only that one is
 * saved (as Generated, switched on) and then shown as added. A rerun offers further suggestions; saved, switched-off
 * and own areas are never touched.
 */
export function SuggestInterestAreas(props: {
  hasProfile: boolean
  /** Names of the saved areas: a suggestion already saved is shown as added (plan 7.10). */
  areaNames: string[]
}) {
  const { t } = useI18n()
  const state = useAreaSuggestions()
  const ai = useAiBusy('interest_areas')
  const [adding, setAdding] = useState<number | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const saved = new Set(props.areaNames.map(interestAreaKey))

  async function suggest() {
    setMessage(null)
    setMissing([])
    try {
      const result = await suggestInterestAreas()
      if (result.status === 'no_input') setMessage({ ok: false, text: t('areas.suggest.noInput') })
      else if (result.status === 'insufficient') {
        setMessage({ ok: false, text: t('areas.suggest.insufficient') })
        setMissing(result.missing)
      } else if (result.count === 0) setMessage({ ok: false, text: t('areas.suggest.onlyRepeats') })
      else if (result.repeats > 0) setMessage({ ok: true, text: t('areas.suggest.repeats', { n: result.repeats }) })
    } catch (e) {
      // Saved areas and the earlier choice are never touched by an error or a cancel.
      setMessage({ ok: false, text: `${translateError(t, e)} ${t('areas.suggest.keptOnError')}` })
    }
  }

  /** Plan 7.10: "Add to interests" adds this one suggestion (switched on); the others stay suggestions. */
  async function add(i: number) {
    if (!state.at || adding !== null) return
    setMessage(null)
    setAdding(i)
    try {
      await pickAreaSuggestions(state.at, [i])
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    } finally {
      setAdding(null)
    }
  }

  return (
    <div className="area-suggest">
      <div className="toolbar">
        <button
          disabled={state.running || ai.blocked || !props.hasProfile}
          title={ai.reason ?? (props.hasProfile ? t('areas.suggest.hint') : t('areas.suggest.noInput'))}
          onClick={() => void suggest()}
        >
          {state.running ? t('areas.suggest.running') : t('areas.suggest.button')}
        </button>
        {state.running && (
          <button className="link" onClick={() => void cancelAreaSuggestions()}>
            {t('prefs.cancel')}
          </button>
        )}
      </div>
      <small className="muted">
        {props.hasProfile ? t('areas.suggest.offline', { max: MAX_AREA_SUGGESTIONS }) : t('areas.suggest.noInput')}
      </small>
      {message && <div className={message.ok ? 'ok-box' : 'warn-box'}>{message.text}</div>}
      {missing.length > 0 && (
        <div className="small">
          {t('areas.suggest.whatToAdd')}
          <ul>
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {state.suggestions.length > 0 && (
        <section className="area-suggestions" aria-labelledby="area-suggestions-title">
          <h4 id="area-suggestions-title">{t('areas.suggest.title', { n: state.suggestions.length })}</h4>
          <p className="muted small">{t('areas.suggest.pickHint')}</p>
          <ul className="interest-areas">
            {state.suggestions.map((s, i) => {
              const added = saved.has(interestAreaKey(s.name))
              return (
                <li key={`${state.at}:${i}`} className="interest-area suggestion">
                  <div className="preference-body">
                    <div className="preference-head">
                      <b className="interest-area-name">{s.name}</b>
                      <span className="origin-tag generated" title={t('areas.origin.generatedHint')}>
                        {t('areas.origin.generated')}
                      </span>
                      <span className="preference-actions">
                        {added ? (
                          <span className="badge ok">{t('areas.added')}</span>
                        ) : (
                          <button
                            className="small"
                            disabled={adding !== null}
                            aria-label={t('areas.addToInterestsAria', { name: s.name })}
                            onClick={() => void add(i)}
                          >
                            {adding === i ? t('areas.adding') : t('areas.addToInterests')}
                          </button>
                        )}
                      </span>
                    </div>
                    <p className="preference-text small">{s.basis}</p>
                    {s.quote && <p className="small muted">{t('areas.suggest.quote', { quote: s.quote })}</p>}
                    {s.examples.length > 0 && (
                      <p className="small muted interest-area-examples">
                        {t('areas.examples')}: {s.examples.join(', ')}
                      </p>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="muted small">{t('areas.hypothesis')}</p>
          {state.missing.length > 0 && (
            <p className="muted small">
              {t('areas.suggest.whatToAdd')} {state.missing.join('; ')}
            </p>
          )}
          <div className="toolbar">
            <button className="link" onClick={() => void dismissAreaSuggestions()}>
              {t('areas.suggest.dismiss')}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
