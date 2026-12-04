import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { countryName, isCountryCode, matchCountry, parseCountries, searchCountries } from '@contract/search/countries'
import { useI18n } from '../i18n'
import { FieldInfo } from './FieldInfo'
import { CloseIcon } from './icons'

/** Delay between the last keystroke and the search (plan 3.8: about 250 ms). */
export const COUNTRY_SEARCH_DEBOUNCE_MS = 250

/**
 * The one country picker of the app (plans 3.8 and 7.5): the job geography on "About me" and the exclusion
 * countries of the hard rules. The value is a list of ISO codes; names are shown in the UI language.
 *
 * - A combobox with a multi-select list: every country when the field is empty, otherwise the matches of what was
 *   typed in English or Russian, or a code, whatever the UI language (searched ~250 ms after the last keystroke,
 *   no network). When the match came from another name than the UI one ("Германия" in the English UI), that name
 *   is the option's second line.
 * - Picking toggles a country; picked ones are ticked in the list and shown as tags with a remove button; "Clear"
 *   removes all. Repeats are impossible.
 * - Keyboard: arrows move, Enter adds the highlighted country after typing (toggles while browsing), Escape closes, Backspace in an empty field removes the last tag. Enter with
 *   no option highlighted adds the countries typed as a comma-separated list ("Poland, Germany").
 * - Values that are not codes (geography saved before the picker, e.g. "Remote Europe") stay as warning tags with
 *   the countries they could mean; the user picks one or removes them — nothing is guessed or dropped.
 */
export function CountryMultiSelect(props: {
  label: string
  /** Short explanation behind an (i) right of the label (plan 7.5). */
  info?: string
  value: string[]
  onChange(next: string[]): void
  /** id of a hint under the field, read with the input. */
  describedBy?: string
}) {
  const { t, language } = useI18n()
  const id = useId()
  const listId = `${id}-list`
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  /** Opens upwards when there is not enough room under the field (compact window). */
  const [upwards, setUpwards] = useState(false)
  const [notFound, setNotFound] = useState<string[]>([])
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const name = (code: string) => countryName(code, language)
  const codes = props.value.filter(isCountryCode)
  const unclear = props.value.filter((v) => !isCountryCode(v))

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), COUNTRY_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])
  // The list depends on the debounced text only, so it does not jump while typing.
  const options = useMemo(() => searchCountries(debounced, language), [debounced, language])
  useEffect(() => setActive(debounced.trim() ? 0 : -1), [debounced, language])

  // Closes on a click outside the field and its list.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open || !box.current) return
    const r = box.current.getBoundingClientRect()
    setUpwards(window.innerHeight - r.bottom < 280 && r.top > window.innerHeight - r.bottom)
  }, [open])

  useEffect(() => {
    if (active < 0) return
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  /**
   * Plan 7.10: after a country is picked from a search, the field is cleared and the full list is back at once, so the
   * next country can be typed straight away. The debounced text is reset too, so a pending search of the old text
   * cannot bring the old matches back. Typing, closing the list or removing a tag never clears the field.
   */
  function clearSearch(next = '') {
    setQuery(next)
    setDebounced(next)
    setNotFound([])
  }

  function toggle(code: string) {
    props.onChange(props.value.includes(code) ? props.value.filter((c) => c !== code) : [...props.value, code])
  }

  /** Enter without a highlighted option: "Poland, Germany" adds both; what is not recognized stays in the field. */
  function addTyped() {
    const { codes: found, problems } = parseCountries(query)
    if (found.length) props.onChange([...props.value, ...found.filter((c) => !props.value.includes(c))])
    clearSearch(problems.map((p) => p.input).join(', '))
    setNotFound(problems.map((p) => p.input))
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) setOpen(true)
      const last = options.length - 1
      setActive((a) => (e.key === 'ArrowDown' ? (a >= last ? 0 : a + 1) : a <= 0 ? last : a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // With text typed, Enter adds the highlighted country (never removes it) and clears the field for the next
      // one; while browsing the full list (empty field) it toggles, like a click. The list must already show the
      // text typed now (after the debounce), otherwise the typed text itself is added.
      const option = open && active >= 0 && debounced === query ? options[active] : undefined
      if (option && query.trim()) {
        if (!props.value.includes(option.code)) props.onChange([...props.value, option.code])
        clearSearch()
      } else if (option) toggle(option.code)
      else if (query.trim()) addTyped()
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    } else if (e.key === 'Backspace' && !query && props.value.length) {
      props.onChange(props.value.slice(0, -1))
    } else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <div className="field country-tags country-select" ref={box}>
      <div className="field-label">
        <label htmlFor={`${id}-input`}>{props.label}</label>
        {props.info && <FieldInfo field={props.label} text={props.info} />}
      </div>
      {/* The list is placed against the input box, so a long label above it is never covered. */}
      <div className="country-anchor">
        <div className="tag-box" onClick={() => input.current?.focus()}>
          {codes.map((code) => (
            <span key={code} className="tag">
              {name(code)}
              <button
                type="button"
                className="icon tag-remove"
                aria-label={t('countries.remove', { country: name(code) })}
                title={t('countries.remove', { country: name(code) })}
                onClick={() => toggle(code)}
              >
                <CloseIcon />
              </button>
            </span>
          ))}
          {unclear.map((text) => (
            <span key={text} className="tag warn" title={t('countries.unclearHint')}>
              {text}
              <button
                type="button"
                className="icon tag-remove"
                aria-label={t('countries.remove', { country: text })}
                title={t('countries.remove', { country: text })}
                onClick={() => toggle(text)}
              >
                <CloseIcon />
              </button>
            </span>
          ))}
          <input
            ref={input}
            id={`${id}-input`}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
            aria-describedby={props.describedBy}
            value={query}
            placeholder={props.value.length ? t('countries.placeholderMore') : t('countries.placeholder')}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              setNotFound([])
              setOpen(true)
            }}
            onKeyDown={onKeyDown}
          />
          {props.value.length > 0 && (
            <button
              type="button"
              className="link small country-clear"
              onClick={(e) => {
                e.stopPropagation()
                props.onChange([])
              }}
            >
              {t('countries.clear')}
            </button>
          )}
        </div>

        {open && (
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={props.label}
            className={upwards ? 'country-list up' : 'country-list'}
          >
            {options.length === 0 && (
              <li className="country-empty muted small" role="presentation">
                {t('countries.empty', { query: debounced.trim() })}
              </li>
            )}
            {options.map((o, i) => {
              const selected = props.value.includes(o.code)
              return (
                <li
                  key={o.code}
                  id={`${id}-opt-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={selected}
                  className={`${i === active ? 'active' : ''}${selected ? ' selected' : ''}`}
                  // Keeps the focus in the field, so typing can go on after a pick.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    toggle(o.code)
                    // A pick from a search clears it; unticking a country is not a pick.
                    if (!selected && query) clearSearch()
                  }}
                  onMouseMove={() => setActive(i)}
                >
                  <span className="check" aria-hidden="true">
                    {selected ? '✓' : ''}
                  </span>
                  <span className="country-option">
                    <span>{name(o.code)}</span>
                    {o.via && <span className="muted small">{o.via}</span>}
                  </span>
                  <span className="muted small code">{o.code}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {notFound.length > 0 && (
        <div className="small error country-problem" role="alert">
          {t('countries.notRecognized', { input: notFound.join(', ') })}
        </div>
      )}
      {unclear.map((text) => {
        const m = matchCountry(text)
        const choices = m.ok ? [m.code] : m.options
        return (
          <div key={text} className="small warn country-problem" role="status">
            {t(choices.length ? 'countries.unclear' : 'countries.unclearNoOptions', { input: text })}
            {choices.map((code) => (
              <button
                key={code}
                type="button"
                className="link small"
                onClick={() => props.onChange([...new Set(props.value.map((v) => (v === text ? code : v)))])}
              >
                {name(code)} ({code})
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}
