import { useState } from 'react'
import { HARD_RULE_LISTS, SOFT_CRITERIA_LISTS, type SearchCriteria } from '@contract/search/request'
import { setProfile } from '@/entities/profile'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { CountryTagsInput } from './CountryTagsInput'

type HardList = (typeof HARD_RULE_LISTS)[number]
type SoftList = (typeof SOFT_CRITERIA_LISTS)[number]

/** Lists are edited as text, one item per line; the main process trims and de-duplicates them. */
interface Form {
  hard: Record<HardList, string>
  soft: Record<SoftList, string>
  excludedCompanyCountries: string[]
  allowNonSeniorTitles: boolean
}

function toForm(c: SearchCriteria): Form {
  return {
    hard: Object.fromEntries(HARD_RULE_LISTS.map((k) => [k, c.hard[k].join('\n')])) as Form['hard'],
    soft: Object.fromEntries(SOFT_CRITERIA_LISTS.map((k) => [k, c.soft[k].join('\n')])) as Form['soft'],
    excludedCompanyCountries: c.hard.excludedCompanyCountries,
    allowNonSeniorTitles: c.soft.allowNonSeniorTitles
  }
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

function fromForm(f: Form): SearchCriteria {
  return {
    hard: {
      requiredFrameworksAnyOf: lines(f.hard.requiredFrameworksAnyOf),
      excludedSeniority: lines(f.hard.excludedSeniority),
      excludedRoleTypes: lines(f.hard.excludedRoleTypes),
      excludedDomains: lines(f.hard.excludedDomains),
      excludedCompanyCountries: f.excludedCompanyCountries,
      mustNotClaim: lines(f.hard.mustNotClaim)
    },
    soft: {
      preferredRoles: lines(f.soft.preferredRoles),
      allowNonSeniorTitles: f.allowNonSeniorTitles,
      interestingDomains: lines(f.soft.interestingDomains)
    }
  }
}

/** Hard rules (a role that breaks one is dropped) and soft preferences (ranking only) used by every search. */
export function SearchRulesForm(props: { saved: SearchCriteria }) {
  const { t } = useI18n()
  const [form, setForm] = useState<Form>(() => toForm(props.saved))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const dirty = JSON.stringify(fromForm(form)) !== JSON.stringify(props.saved)

  async function save() {
    setMessage(null)
    try {
      const next = await window.api.profile.saveCriteria(fromForm(form))
      setProfile(next)
      setForm(toForm(next.criteria))
      setMessage({ ok: true, text: t('profile.saved') })
    } catch (e) {
      setMessage({ ok: false, text: translateError(t, e) })
    }
  }

  const listField = (group: 'hard' | 'soft', key: HardList | SoftList) => (
    <label className="field" key={key}>
      <span>{t(`rules.${key}` as MessageKey)}</span>
      <textarea
        rows={3}
        value={group === 'hard' ? form.hard[key as HardList] : form.soft[key as SoftList]}
        onChange={(e) =>
          setForm(
            group === 'hard'
              ? { ...form, hard: { ...form.hard, [key]: e.target.value } }
              : { ...form, soft: { ...form.soft, [key]: e.target.value } }
          )
        }
      />
    </label>
  )

  return (
    <>
      <div className="card">
        <h3>{t('rules.hardTitle')}</h3>
        <p className="muted">{t('rules.hardHint')}</p>
        {HARD_RULE_LISTS.map((k) => listField('hard', k))}
        <CountryTagsInput
          label={t('rules.excludedCompanyCountries')}
          value={form.excludedCompanyCountries}
          onChange={(excludedCompanyCountries) => setForm({ ...form, excludedCompanyCountries })}
        />
        <p className="muted small">{t('rules.excludedCompanyCountriesHint')}</p>
      </div>

      <div className="card">
        <h3>{t('rules.softTitle')}</h3>
        <p className="muted">{t('rules.softHint')}</p>
        {SOFT_CRITERIA_LISTS.map((k) => listField('soft', k))}
        <label className="checkbox block">
          <input
            type="checkbox"
            checked={form.allowNonSeniorTitles}
            onChange={(e) => setForm({ ...form, allowNonSeniorTitles: e.target.checked })}
          />
          {t('rules.allowNonSeniorTitles')}
        </label>

        <div className="toolbar">
          <button className="primary" disabled={!dirty} onClick={() => void save()}>
            {t('profile.save')}
          </button>
          {dirty && (
            <button onClick={() => setForm(toForm(props.saved))} className="link">
              {t('profile.revert')}
            </button>
          )}
        </div>
      </div>

      {message && <div className={message.ok ? 'ok-box' : 'error-box'}>{message.text}</div>}
    </>
  )
}
