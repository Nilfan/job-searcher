/**
 * Countries as stable ISO 3166-1 alpha-2 codes (Stage 3.8), shared by main and renderer. No zod here.
 * Names come from the runtime's `Intl.DisplayNames` in English and Russian, plus common aliases; input that
 * matches several countries or none is reported back to the user instead of being guessed.
 */

/** ISO 3166-1 alpha-2, plus XK (Kosovo, user-assigned but widely used). */
export const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO ' +
  'JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR ' +
  'MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO ' +
  'RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV ' +
  'TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ')

const CODE_SET = new Set(COUNTRY_CODES)

/** Names people write that the runtime's display names do not give. Keys are normalized. */
const ALIASES: Record<string, string> = {
  usa: 'US',
  'united states of america': 'US',
  america: 'US',
  сша: 'US',
  америка: 'US',
  'соединенные штаты америки': 'US',
  uk: 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  британия: 'GB',
  англия: 'GB',
  'соединенное королевство': 'GB',
  holland: 'NL',
  голландия: 'NL',
  'czech republic': 'CZ',
  'чешская республика': 'CZ',
  'russian federation': 'RU',
  рф: 'RU',
  'российская федерация': 'RU',
  белоруссия: 'BY',
  byelorussia: 'BY',
  молдавия: 'MD',
  киргизия: 'KG',
  kirghizia: 'KG',
  turkey: 'TR',
  turkiye: 'TR',
  uae: 'AE',
  'объединенные арабские эмираты': 'AE',
  'south korea': 'KR',
  'южная корея': 'KR',
  'north korea': 'KP',
  'северная корея': 'KP',
  'ivory coast': 'CI',
  burma: 'MM',
  бирма: 'MM',
  macedonia: 'MK',
  македония: 'MK',
  swaziland: 'SZ',
  свазиленд: 'SZ',
  'cape verde': 'CV',
  vatican: 'VA',
  palestine: 'PS',
  палестина: 'PS'
}

/** Names that mean several countries: the user has to pick one. */
const AMBIGUOUS: Record<string, string[]> = {
  korea: ['KR', 'KP'],
  корея: ['KR', 'KP'],
  congo: ['CG', 'CD'],
  конго: ['CG', 'CD'],
  'virgin islands': ['VG', 'VI'],
  'виргинские острова': ['VG', 'VI']
}

/** Lowercase, no accents, ё → е, punctuation as spaces. */
function key(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function displayNames(locale: 'en' | 'ru'): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' })
  } catch {
    return null
  }
}

let index: Map<string, Set<string>> | null = null

/** Normalized name → codes, built once from display names (whole name and its parts) and aliases. */
function nameIndex(): Map<string, Set<string>> {
  if (index) return index
  const map = new Map<string, Set<string>>()
  const add = (name: string, code: string) => {
    const k = key(name)
    if (!k) return
    if (!map.has(k)) map.set(k, new Set())
    map.get(k)!.add(code)
  }
  for (const names of [displayNames('en'), displayNames('ru')]) {
    if (!names) continue
    for (const code of COUNTRY_CODES) {
      const name = names.of(code)
      if (!name || name === code) continue
      add(name, code)
      // "Myanmar (Burma)" → also "Myanmar" and "Burma"; "Congo - Kinshasa" stays whole only.
      const paren = /^(.*?)\s*\((.*)\)$/.exec(name)
      if (paren) {
        add(paren[1], code)
        add(paren[2], code)
      }
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) add(alias, code)
  index = map
  return map
}

/** Name of a country code in the UI language; the code itself when the runtime has no name. */
export function countryName(code: string, locale: 'en' | 'ru' = 'en'): string {
  return displayNames(locale)?.of(code) ?? code
}

export type CountryMatch =
  { ok: true; code: string } | { ok: false; input: string; kind: 'ambiguous' | 'unknown'; options: string[] }

/** One country written by a person: a code ("UA"), or an English or Russian name or common alias. */
export function matchCountry(input: string): CountryMatch {
  const text = input.trim()
  if (/^[A-Za-z]{2}$/.test(text) && CODE_SET.has(text.toUpperCase())) return { ok: true, code: text.toUpperCase() }
  const k = key(text)
  const ambiguous = AMBIGUOUS[k]
  if (ambiguous) return { ok: false, input: text, kind: 'ambiguous', options: ambiguous }
  // An alias is what people mean by the name, even if a display name contains it as a qualifier.
  if (ALIASES[k]) return { ok: true, code: ALIASES[k] }
  const codes = nameIndex().get(k)
  if (codes?.size === 1) return { ok: true, code: [...codes][0] }
  if (codes && codes.size > 1) return { ok: false, input: text, kind: 'ambiguous', options: [...codes] }
  // Not recognized: offer countries whose name starts with or contains what was typed.
  const options = new Set<string>()
  if (k.length >= 3)
    for (const [name, cs] of nameIndex())
      if (name.startsWith(k) || name.includes(` ${k}`)) for (const c of cs) options.add(c)
  return { ok: false, input: text, kind: 'unknown', options: [...options].slice(0, 5) }
}

/**
 * Countries typed as one comma-separated (or line-separated) text: recognized codes in input order without
 * repeats, and what has to be clarified.
 */
export function parseCountries(text: string): {
  codes: string[]
  problems: Extract<CountryMatch, { ok: false }>[]
} {
  const codes: string[] = []
  const problems: Extract<CountryMatch, { ok: false }>[] = []
  for (const part of text.split(/[,;\n]/)) {
    if (!part.trim()) continue
    const m = matchCountry(part)
    if (m.ok) {
      if (!codes.includes(m.code)) codes.push(m.code)
    } else problems.push(m)
  }
  return { codes, problems }
}

/** Stored or received codes: known codes only, upper case, in order, without repeats. */
export function normalizeCountryCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const x of value) {
    if (typeof x !== 'string') continue
    const code = x.trim().toUpperCase()
    if (CODE_SET.has(code) && !out.includes(code)) out.push(code)
  }
  return out
}

/** A country as the model wrote it (code or name) → its code, or null when not clear. */
export function countryCode(value: string): string | null {
  const m = matchCountry(value)
  return m.ok ? m.code : null
}
