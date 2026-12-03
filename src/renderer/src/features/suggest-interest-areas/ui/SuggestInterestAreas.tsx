import { useState } from 'react'
import { MAX_AREA_SUGGESTIONS } from '@contract/search/interest-areas'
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
 * resume, wishes and soft rules. Suggestions come as unticked cards: only the ones the user ticks are saved (as
 * Generated, switched on). A rerun offers further suggestions; saved, switched-off and own areas are never touched.
 */
export function SuggestInterestAreas(props: { hasProfile: boolean }) {
  const { t } = useI18n()
  const state = useAreaSuggestions()
  const ai = useAiBusy('interest_areas')
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [missing, setMissing] = useState<string[]>([])

  async function suggest() {
    setMessage(null)
    setMissing([])
    setTicked(new Set())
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

  async function pick() {
    if (!state.at) return
    setMessage(null)
    try {
      const { added, skipped } = await pickAreaSuggestions(state.at, [...ticked])
      setTicked(new Set())
      setMessage({
        ok: true,
        text: skipped ? t('areas.suggest.addedSkipped', { n: added, skipped }) : t('areas.suggest.added', { n: added })
      })
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    }
  }

  const toggle = (i: number, on: boolean) =>
    setTicked((cur) => {
      const next = new Set(cur)
      if (on) next.add(i)
      else next.delete(i)
      return next
    })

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
        <fieldset className="area-suggestions">
          <legend>{t('areas.suggest.title', { n: state.suggestions.length })}</legend>
          <p className="muted small">{t('areas.suggest.pickHint')}</p>
          <ul className="interest-areas">
            {state.suggestions.map((s, i) => (
              <li key={`${state.at}:${i}`} className="interest-area">
                <input
                  id={`area-suggestion-${i}`}
                  type="checkbox"
                  className="preference-toggle"
                  checked={ticked.has(i)}
                  onChange={(e) => toggle(i, e.target.checked)}
                />
                <div className="preference-body">
                  <div className="preference-head">
                    <label htmlFor={`area-suggestion-${i}`}>
                      <b className="interest-area-name">{s.name}</b>
                    </label>
                    <span className="origin-tag generated" title={t('areas.origin.generatedHint')}>
                      {t('areas.origin.generated')}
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
            ))}
          </ul>
          <p className="muted small">{t('areas.hypothesis')}</p>
          {state.missing.length > 0 && (
            <p className="muted small">
              {t('areas.suggest.whatToAdd')} {state.missing.join('; ')}
            </p>
          )}
          <div className="toolbar">
            <button className="primary" disabled={ticked.size === 0} onClick={() => void pick()}>
              {t('areas.suggest.addPicked', { n: ticked.size })}
            </button>
            <button className="link" onClick={() => void dismissAreaSuggestions().then(() => setTicked(new Set()))}>
              {t('areas.suggest.dismiss')}
            </button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
