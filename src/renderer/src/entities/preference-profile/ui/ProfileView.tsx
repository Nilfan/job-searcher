import { PROFILE_FORMAT } from '@contract/search/preference-constants'
import type { CompanyInput, JobInput, PreferenceCards } from '@contract/search/preferences'
import type { PreferenceProfile } from '@contract/types'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { ChevronDownIcon } from '@/shared/ui'
import { useState } from 'react'
import { setPreferenceEnabled } from '../model/preferences'
import { LegacyProfileView } from './LegacyProfileView'

type SourceRecord = CompanyInput | JobInput

/**
 * A saved profile. Card format (Stage 3.5): one card per preference with its title and direction; the
 * conclusion, explanation, confidence and the rated records it rests on are in the card's details.
 * Older versions are shown in their own format.
 */
export function ProfileView({ profile }: { profile: PreferenceProfile }) {
  const { t } = useI18n()
  const [toggleError, setToggleError] = useState<string | null>(null)
  const c = profile.content
  if (c.format !== PROFILE_FORMAT) return <LegacyProfileView profile={profile} />
  const answer = c.answer as PreferenceCards
  const records = new Map(profile.records.map((r) => [r.id, r]))
  const onlyName = profile.records.filter((r) => r.onlyName)
  const off = new Set(profile.disabled)

  async function toggle(index: number, enabled: boolean) {
    setToggleError(null)
    try {
      await setPreferenceEnabled(profile.id, index, enabled)
    } catch (e) {
      setToggleError(translateError(t, e))
    }
  }

  return (
    <div className="profile-view">
      {c.preliminary && <div className="warn-box">{t('prefs.preliminary')}</div>}
      <p>{answer.summary}</p>

      {answer.preferences.length === 0 ? (
        <div className="warn-box">{t('prefs.noCards')}</div>
      ) : (
        <>
          {toggleError && <div className="error-box">{toggleError}</div>}
          <ul className="preference-cards">
            {answer.preferences.map((p, n) => (
              <li key={n} className={`preference-item ${p.direction}${off.has(n) ? ' off' : ''}`}>
                <input
                  type="checkbox"
                  className="preference-toggle"
                  checked={!off.has(n)}
                  onChange={(e) => void toggle(n, e.target.checked)}
                  aria-label={t('prefs.useInSearch', { title: p.title })}
                  title={t(off.has(n) ? 'prefs.offHint' : 'prefs.onHint')}
                />
                <details>
                  <summary>
                    <span className={`badge ${p.direction === 'more' ? 'ok' : 'warn'}`}>
                      {t(`prefs.direction.${p.direction}`)}
                    </span>
                    <b>{p.title}</b>
                    {p.tentative && <span className="badge">{t('prefs.tentative')}</span>}
                    <span className="preference-chevron" aria-hidden="true">
                      <ChevronDownIcon />
                    </span>
                  </summary>
                  <div className="preference-details">
                    <p>{p.conclusion}</p>
                    <p className="small">{p.explanation}</p>
                    <p className="small muted">
                      {t(`prefs.confidence.${p.confidence}`)} · {t(`prefs.aspect.${p.aspect}` as MessageKey)}
                    </p>
                    <SourceList title={t('prefs.basedOn')} ids={p.supportingIds} records={records} />
                    {p.counterIds.length > 0 && (
                      <SourceList title={t('prefs.counter')} ids={p.counterIds} records={records} />
                    )}
                    {p.caveats.length > 0 && (
                      <div className="small">
                        {t('prefs.caveats')}:
                        <ul>
                          {p.caveats.map((x, k) => (
                            <li key={k}>{x}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {p.direction === 'less' && <p className="muted small">{t('prefs.lessIsNotBan')}</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}

      {onlyName.length > 0 && (
        <div className="warn-box">
          {t(`prefs.onlyNameUsed.${c.kind}`, {
            n: onlyName.length,
            names: onlyName.map((r) => ('name' in r ? r.name : r.title)).join(', ')
          })}
        </div>
      )}

      {answer.gaps.length > 0 && (
        <section>
          <h4>{t('prefs.unknown')}</h4>
          <ul className="small">
            {answer.gaps.map((g, n) => (
              <li key={n}>{g}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** The rated records a card cites, with stars and note as they were at build time. */
function SourceList(props: { title: string; ids: number[]; records: Map<number, SourceRecord> }) {
  const { t } = useI18n()
  return (
    <div className="small">
      {props.title}:
      <ul className="preference-sources">
        {props.ids.map((id) => {
          const r = props.records.get(id)
          if (!r)
            return (
              <li key={id} className="muted">
                #{id}
              </li>
            )
          const max = 'name' in r ? 4 : 5
          return (
            <li key={id}>
              {'name' in r ? r.name : `${r.title} — ${r.company}`}
              {r.rating !== null && (
                <span className="stars-static" aria-label={t('prefs.ratingOf', { n: r.rating, max })}>
                  {' '}
                  {'★'.repeat(r.rating)}
                  {'☆'.repeat(max - r.rating)}
                </span>
              )}
              {'closed' in r && r.closed && <span className="muted"> ({t('validity.closed')})</span>}
              {r.note && <div className="muted">“{r.note}”</div>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
