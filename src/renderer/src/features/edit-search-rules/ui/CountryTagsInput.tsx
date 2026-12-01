import { useState } from 'react'
import { countryName, parseCountries, type CountryMatch } from '@contract/search/countries'
import { useI18n } from '@/shared/i18n'
import { CloseIcon } from '@/shared/ui'

type Problem = Extract<CountryMatch, { ok: false }>

/**
 * Countries as removable tags (Stage 3.8). The user types names in English or Russian, or codes, separated by
 * commas; Enter, a comma or leaving the field turns recognized ones into tags (repeats dropped). Ambiguous or
 * unknown input is listed under the field, quoted, with the options to pick from; nothing is guessed.
 */
export function CountryTagsInput(props: { value: string[]; onChange: (codes: string[]) => void; label: string }) {
  const { t, language } = useI18n()
  const [text, setText] = useState('')
  const [problems, setProblems] = useState<Problem[]>([])
  const name = (code: string) => countryName(code, language)

  function commit(input: string) {
    const { codes, problems } = parseCountries(input)
    const next = [...props.value, ...codes.filter((c) => !props.value.includes(c))]
    if (next.length !== props.value.length) props.onChange(next)
    // What could not be recognized leaves the field (so the next country is typed on its own) and waits below,
    // quoted, with the options to pick from.
    setProblems((current) => [...current.filter((c) => !problems.some((p) => p.input === c.input)), ...problems])
    setText('')
  }

  function pick(problem: Problem, code: string) {
    if (!props.value.includes(code)) props.onChange([...props.value, code])
    setProblems((current) => current.filter((p) => p !== problem))
  }

  return (
    <div className="field country-tags">
      <span>{props.label}</span>
      <div className="tag-box">
        {props.value.map((code) => (
          <span key={code} className="tag">
            {name(code)}
            <button
              type="button"
              className="icon tag-remove"
              aria-label={t('rules.countryRemove', { country: name(code) })}
              title={t('rules.countryRemove', { country: name(code) })}
              onClick={() => props.onChange(props.value.filter((c) => c !== code))}
            >
              <CloseIcon />
            </button>
          </span>
        ))}
        <input
          value={text}
          aria-label={props.label}
          placeholder={props.value.length ? t('rules.countryAddMore') : t('rules.countryPlaceholder')}
          onChange={(e) => {
            const v = e.target.value
            // A typed comma closes the entries before it.
            if (/[,;]\s*$/.test(v)) commit(v)
            else setText(v)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit(text)
            } else if (e.key === 'Backspace' && !text && props.value.length) props.onChange(props.value.slice(0, -1))
          }}
          onBlur={() => text.trim() && commit(text)}
        />
      </div>
      {problems.map((p, n) => (
        <div key={n} className="small error country-problem" role="alert">
          {t(
            p.kind === 'ambiguous'
              ? 'rules.countryAmbiguous'
              : p.options.length
                ? 'rules.countryUnknown'
                : 'rules.countryUnknownNoOptions',
            { input: p.input }
          )}
          {p.options.map((code) => (
            <button key={code} type="button" className="link small" onClick={() => pick(p, code)}>
              {name(code)} ({code})
            </button>
          ))}
          <button
            type="button"
            className="icon"
            aria-label={t('rules.countryDismiss', { input: p.input })}
            title={t('rules.countryDismiss', { input: p.input })}
            onClick={() => setProblems((current) => current.filter((x) => x !== p))}
          >
            <CloseIcon />
          </button>
        </div>
      ))}
    </div>
  )
}
