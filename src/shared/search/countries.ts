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

/**
 * Names people write that the runtime's display names do not give: short, colloquial, official and older names
 * in English and Russian (plan 7.5). Keys are normalized (see `key`). Generic official forms ("Republic of X",
 * "Республика X", "X, Republic of") are also handled by `stripOfficial`, so they are not all listed here.
 */
const ALIASES: Record<string, string> = {
  // United States
  usa: 'US',
  us: 'US',
  'u s': 'US',
  'u s a': 'US',
  'united states of america': 'US',
  america: 'US',
  сша: 'US',
  америка: 'US',
  штаты: 'US',
  'соединенные штаты америки': 'US',
  // United Kingdom
  uk: 'GB',
  'u k': 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  'united kingdom of great britain and northern ireland': 'GB',
  британия: 'GB',
  англия: 'GB',
  шотландия: 'GB',
  уэльс: 'GB',
  'северная ирландия': 'GB',
  'соединенное королевство': 'GB',
  'объединенное королевство': 'GB',
  'соединенное королевство великобритании и северной ирландии': 'GB',
  // Europe
  deutschland: 'DE',
  фрг: 'DE',
  holland: 'NL',
  голландия: 'NL',
  'czech republic': 'CZ',
  'чешская республика': 'CZ',
  'slovak republic': 'SK',
  'словацкая республика': 'SK',
  eire: 'IE',
  'republic of ireland': 'IE',
  'республика ирландия': 'IE',
  'russian federation': 'RU',
  рф: 'RU',
  'российская федерация': 'RU',
  белоруссия: 'BY',
  byelorussia: 'BY',
  belorussia: 'BY',
  молдавия: 'MD',
  moldavia: 'MD',
  bosnia: 'BA',
  'bosnia and herzegovina': 'BA',
  босния: 'BA',
  macedonia: 'MK',
  македония: 'MK',
  turkey: 'TR',
  turkiye: 'TR',
  'турецкая республика': 'TR',
  'holy see': 'VA',
  vatican: 'VA',
  'святой престол': 'VA',
  'французская республика': 'FR',
  'итальянская республика': 'IT',
  'португальская республика': 'PT',
  'швейцарская конфедерация': 'CH',
  'swiss confederation': 'CH',
  'австрийская республика': 'AT',
  'эллинская республика': 'GR',
  'hellenic republic': 'GR',
  'королевство нидерландов': 'NL',
  'kingdom of the netherlands': 'NL',
  // Former USSR, Caucasus, Central Asia
  киргизия: 'KG',
  кыргызстан: 'KG',
  киргизстан: 'KG',
  kirghizia: 'KG',
  'kyrgyz republic': 'KG',
  'кыргызская республика': 'KG',
  туркмения: 'TM',
  // Asia
  'south korea': 'KR',
  'korea republic of': 'KR',
  'korea south': 'KR',
  'корея республика': 'KR',
  'republic of korea': 'KR',
  rok: 'KR',
  'южная корея': 'KR',
  'north korea': 'KP',
  'korea democratic people s republic of': 'KP',
  'korea north': 'KP',
  dprk: 'KP',
  'democratic people s republic of korea': 'KP',
  'северная корея': 'KP',
  кндр: 'KP',
  prc: 'CN',
  'people s republic of china': 'CN',
  'mainland china': 'CN',
  кнр: 'CN',
  'китайская народная республика': 'CN',
  'hong kong': 'HK',
  гонконг: 'HK',
  macau: 'MO',
  macao: 'MO',
  макао: 'MO',
  'viet nam': 'VN',
  lao: 'LA',
  'lao pdr': 'LA',
  burma: 'MM',
  бирма: 'MM',
  persia: 'IR',
  персия: 'IR',
  'syrian arab republic': 'SY',
  'сирийская арабская республика': 'SY',
  uae: 'AE',
  emirates: 'AE',
  эмираты: 'AE',
  'объединенные арабские эмираты': 'AE',
  ksa: 'SA',
  кса: 'SA',
  'east timor': 'TL',
  'timor leste': 'TL',
  'тимор лесте': 'TL',
  palestine: 'PS',
  палестина: 'PS',
  // Africa
  'ivory coast': 'CI',
  'берег слоновой кости': 'CI',
  'cabo verde': 'CV',
  'cape verde': 'CV',
  'острова зеленого мыса': 'CV',
  swaziland: 'SZ',
  свазиленд: 'SZ',
  юар: 'ZA',
  rsa: 'ZA',
  drc: 'CD',
  'dr congo': 'CD',
  'democratic republic of the congo': 'CD',
  'congo kinshasa': 'CD',
  дрк: 'CD',
  'др конго': 'CD',
  'демократическая республика конго': 'CD',
  'republic of the congo': 'CG',
  'congo brazzaville': 'CG',
  'республика конго': 'CG',
  // Americas
  brasil: 'BR',
  trinidad: 'TT'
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
      for (const variant of nameVariants(name)) add(variant, code)
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) add(alias, code)
  index = map
  return map
}

/**
 * A display name and the spellings people use for it: "Myanmar (Burma)" → also "Myanmar", "Burma";
 * "Фарерские о-ва" → "Фарерские острова"; "St. Lucia" → "Saint Lucia"; "Trinidad & Tobago" → "… and …" / "… и …";
 * "Hong Kong SAR China" → "Hong Kong". "Congo - Kinshasa" stays whole (plain "Congo" is ambiguous).
 */
function nameVariants(name: string): string[] {
  const out = new Set([name])
  const paren = /^(.*?)\s*\((.*)\)$/.exec(name)
  if (paren) {
    out.add(paren[1])
    if (!/^(САР|США|Великобритания)$/.test(paren[2])) out.add(paren[2])
  }
  for (const n of [...out]) {
    // JS \b does not work with Cyrillic: match the short forms between spaces or at the ends instead.
    out.add(
      n
        .replace(/(^|\s)о-ва(?=\s|$)/g, '$1острова')
        .replace(/(^|\s)о-в(?=\s|$)/g, '$1остров')
        .replace(/(^|\s)Св\./g, '$1Святой')
    )
    out.add(n.replace(/\bSt\./g, 'Saint'))
    out.add(n.replace(/ & /g, ' and '))
    out.add(n.replace(/ & /g, ' и '))
    out.add(n.replace(/ SAR China$/, ''))
  }
  return [...out]
}

/** Official and descriptive wrappers around a country name, tried when the whole text is not a known name. */
const OFFICIAL_PREFIX =
  /^(the |republic of (the )?|the republic of |kingdom of (the )?|state of |federal republic of |commonwealth of |principality of |grand duchy of |islamic republic of |sultanate of |federation of |union of |республика |королевство |государство |федеративная республика |княжество |великое герцогство |султанат |эмират )/
const OFFICIAL_SUFFIX = /( republic of| islamic republic of| kingdom of| the| республика| королевство)$/

/** "Republic of Poland", "Korea, Republic of", "Республика Казахстан" → the name inside, if it is known. */
function stripOfficial(k: string): Set<string> | undefined {
  const index = nameIndex()
  let rest = k
  for (let i = 0; i < 2; i++) {
    const next = rest.replace(OFFICIAL_PREFIX, '').replace(OFFICIAL_SUFFIX, '').trim()
    if (next === rest || !next) break
    rest = next
    const codes = ALIASES[rest] ? new Set([ALIASES[rest]]) : index.get(rest)
    if (codes) return codes
  }
  return undefined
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
  const codes = nameIndex().get(k) ?? stripOfficial(k)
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

/** True for a known country code (upper case), as stored for the job geography and the exclusion rule. */
export function isCountryCode(value: string): boolean {
  return CODE_SET.has(value)
}

/**
 * Job geography (`Preferences.countries`, plan 7.5): country codes, in order, without repeats. Values saved before
 * the country picker (free text such as "Germany" or "Германия") are converted when they name exactly one country;
 * anything else is kept as it was, trimmed, so the user can clarify it — never dropped or guessed.
 */
export function normalizeGeography(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const x of value) {
    if (typeof x !== 'string' || !x.trim()) continue
    const m = matchCountry(x)
    const entry = m.ok ? m.code : x.trim()
    if (!out.includes(entry)) out.push(entry)
  }
  return out
}

/** A geography entry for a prompt: the English name of a code, or an unclarified old value as written. */
export function geographyName(entry: string): string {
  return isCountryCode(entry) ? countryName(entry, 'en') : entry
}

export interface CountryOption {
  code: string
  /**
   * The name the query matched when it is not the country's name in the UI language (the other language's name,
   * a short or official form, an older name), shown as a second line so the match is clear. Null otherwise.
   */
  via: string | null
}

interface SearchEntry {
  code: string
  name: string
  k: string
}

let searchEntries: SearchEntry[] | null = null

const SMALL_WORDS = new Set(['of', 'the', 'and', 'и'])

/**
 * How an alias (stored normalized) is shown on the second line: abbreviations in capitals ("сша" → "США",
 * "uk" → "UK"), other names with capitalized words except small ones ("democratic republic of the congo" →
 * "Democratic Republic of the Congo", "people s" → "People's").
 */
function aliasLabel(alias: string): string {
  if (!alias.includes(' ') && alias.length <= 3) return alias.toUpperCase()
  return alias
    .replace(/ s /g, "'s ")
    .split(' ')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}

/** Every searchable name: both languages' display names with their variants, and the aliases. */
function allSearchEntries(): SearchEntry[] {
  if (searchEntries) return searchEntries
  const out: SearchEntry[] = []
  const seen = new Set<string>()
  const push = (code: string, name: string) => {
    const k = key(name)
    if (!k || seen.has(`${code}|${k}`)) return
    seen.add(`${code}|${k}`)
    out.push({ code, name, k })
  }
  for (const locale of ['en', 'ru'] as const) {
    const names = displayNames(locale)
    if (!names) continue
    for (const code of COUNTRY_CODES) {
      const name = names.of(code)
      if (name && name !== code) for (const v of nameVariants(name)) push(code, v)
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) {
    push(code, aliasLabel(alias))
  }
  searchEntries = out
  return out
}

/**
 * Countries for the picker (plan 7.5). An empty query lists every country by its name in the UI language. Otherwise
 * a query in English or Russian (or a code) finds the same country whatever the UI language: the code itself first,
 * then an exact name ("UK" before "Ukraine"), then names that start with the query, then names with a word that starts with it, then (from 3 letters) names that
 * contain it. Each country appears once, with the name that matched when it is not its UI name.
 */
export function searchCountries(query: string, locale: 'en' | 'ru'): CountryOption[] {
  const uiName = (code: string) => countryName(code, locale)
  const byName = (a: string, b: string) => uiName(a).localeCompare(uiName(b), locale)
  const q = key(query)
  if (!q) return [...COUNTRY_CODES].sort(byName).map((code) => ({ code, via: null }))

  const best = new Map<string, { rank: number; name: string }>()
  const offer = (code: string, rank: number, name: string) => {
    const cur = best.get(code)
    // Prefer the better rank; on a tie, the UI-language name (so no second line is needed).
    if (!cur || rank < cur.rank || (rank === cur.rank && name === uiName(code) && cur.name !== uiName(code)))
      best.set(code, { rank, name })
  }
  const upper = query.trim().toUpperCase()
  if (/^[A-Z]{2}$/.test(upper) && CODE_SET.has(upper)) offer(upper, 0, uiName(upper))
  for (const e of allSearchEntries()) {
    if (e.k === q) offer(e.code, 1, e.name)
    else if (e.k.startsWith(q)) offer(e.code, 2, e.name)
    else if (e.k.includes(` ${q}`)) offer(e.code, 3, e.name)
    else if (q.length >= 3 && e.k.includes(q)) offer(e.code, 4, e.name)
  }
  // An official form ("Республика Казахстан") finds the country inside it.
  const official = stripOfficial(q)
  if (official) for (const code of official) offer(code, 1, query.trim())

  return [...best.entries()]
    .sort(([a, x], [b, y]) => x.rank - y.rank || byName(a, b))
    .map(([code, m]) => ({ code, via: key(m.name) === key(uiName(code)) ? null : m.name }))
}
