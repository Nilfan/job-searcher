import { COMPANY_SECTIONS, JOB_SECTIONS } from '@contract/search/preference-constants'
import type { Insight } from '@contract/search/preferences'
import type { PreferenceProfile } from '@contract/types'
import { useI18n, type MessageKey } from '@/shared/i18n'

/**
 * A version saved in the Stage 3 section format: summary and insights by section. Shown as it was; it is never
 * turned into cards (the user rebuilds the profile for that).
 */
export function LegacyProfileView({ profile }: { profile: PreferenceProfile }) {
  const { t } = useI18n()
  const c = profile.content
  const records = new Map(profile.records.map((r) => [r.id, r]))
  const sections: readonly string[] = c.kind === 'company' ? COMPANY_SECTIONS : JOB_SECTIONS
  const answer = c.answer as unknown as Record<string, Insight[]> & { summary: string; gaps: string[] }

  const recordLabel = (id: number) => {
    const r = records.get(id)
    if (!r) return `#${id}`
    const name = 'name' in r ? r.name : `${r.title} — ${r.company}`
    const stars = r.rating !== null ? ` ${'★'.repeat(r.rating)}` : ''
    const closed = 'closed' in r && r.closed ? ` (${t('validity.closed')})` : ''
    return `${name}${stars}${closed}`
  }

  return (
    <div className="profile-view">
      <div className="warn-box">{t('prefs.oldFormat')}</div>
      {c.preliminary && <div className="warn-box">{t('prefs.preliminary')}</div>}
      <p>{answer.summary}</p>

      {sections.map((section) => {
        const items = answer[section] ?? []
        if (items.length === 0) return null
        return (
          <section key={section}>
            <h4>{t(`prefs.section.${section}` as MessageKey)}</h4>
            <ul className="insights">
              {items.map((i, n) => (
                <li key={n} className={`insight ${i.attitude}`}>
                  <div>
                    <span className={`badge ${i.attitude === 'attracts' ? 'ok' : 'bad'}`}>
                      {t(`prefs.attitude.${i.attitude}`)}
                    </span>
                    <b>{i.statement}</b>
                    <span className="badge">{t(`prefs.confidence.${i.confidence}`)}</span>
                  </div>
                  <div className="small">{i.explanation}</div>
                  <div className="muted small">
                    {t('prefs.basedOn')}: {i.supportingIds.map(recordLabel).join('; ')}
                  </div>
                  {i.gaps.length > 0 && (
                    <div className="muted small">
                      {t('prefs.gaps')}: {i.gaps.join('; ')}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}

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
