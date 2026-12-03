import { describe, expect, it } from 'vitest'
import {
  COUNTRY_CODES,
  countryName,
  geographyName,
  matchCountry,
  normalizeGeography,
  searchCountries
} from '../src/shared/search/countries'

const LOCALES = ['en', 'ru'] as const
const codeOf = (text: string) => {
  const m = matchCountry(text)
  return m.ok ? m.code : null
}

describe('bilingual country names (plan 7.5)', () => {
  it('finds the same country from Russian and English input, whatever the UI language', () => {
    for (const ui of LOCALES)
      for (const [ru, en, code] of [
        ['Германия', 'Germany', 'DE'],
        ['США', 'United States', 'US'],
        ['Великобритания', 'UK', 'GB'],
        ['Нидерланды', 'Holland', 'NL'],
        ['Южная Корея', 'Republic of Korea', 'KR']
      ]) {
        expect(searchCountries(ru, ui)[0].code).toBe(code)
        expect(searchCountries(en, ui)[0].code).toBe(code)
        expect(codeOf(ru)).toBe(code)
        expect(codeOf(en)).toBe(code)
      }
  })

  it('covers the whole list: every country by its English and its Russian name, in both UI languages', () => {
    for (const code of COUNTRY_CODES)
      for (const nameLocale of LOCALES) {
        const name = countryName(code, nameLocale)
        if (name === code) continue
        expect(codeOf(name), `${code}: ${name}`).toBe(code)
        for (const ui of LOCALES)
          expect(
            searchCountries(name, ui).map((o) => o.code),
            `${ui}: ${name}`
          ).toContain(code)
      }
  })

  it('knows common short, official and older forms in both languages', () => {
    const cases: [string, string][] = [
      ['Соединённые Штаты Америки', 'US'],
      ['ФРГ', 'DE'],
      ['Federal Republic of Germany', 'DE'],
      ['Republic of Poland', 'PL'],
      ['Республика Казахстан', 'KZ'],
      ['Korea, Republic of', 'KR'],
      ['КНДР', 'KP'],
      ['КНР', 'CN'],
      ['Кыргызстан', 'KG'],
      ['ЮАР', 'ZA'],
      ['Берег Слоновой Кости', 'CI'],
      ['Фарерские острова', 'FO'],
      ['Saint Lucia', 'LC'],
      ['Trinidad and Tobago', 'TT'],
      ['Тринидад и Тобаго', 'TT'],
      ['The Netherlands', 'NL'],
      ['Королевство Нидерландов', 'NL'],
      ['Шотландия', 'GB'],
      ['Türkiye', 'TR'],
      ['Чешская Республика', 'CZ'],
      ['DRC', 'CD']
    ]
    for (const [text, code] of cases) expect(codeOf(text), text).toBe(code)
  })

  it('still asks when a name means several countries, and does not guess unknown text', () => {
    expect(matchCountry('Корея')).toMatchObject({ ok: false, kind: 'ambiguous' })
    expect(matchCountry('Congo')).toMatchObject({ ok: false, kind: 'ambiguous' })
    expect(matchCountry('Remote Europe')).toMatchObject({ ok: false })
  })

  it('lists each country once, codes first, with the matched name when it is not the UI name', () => {
    for (const q of ['ger', 'гер', 'united', 'ост', 'de']) {
      const codes = searchCountries(q, 'en').map((o) => o.code)
      expect(new Set(codes).size).toBe(codes.length)
    }
    expect(searchCountries('de', 'en')[0]).toEqual({ code: 'DE', via: null })
    expect(searchCountries('Герм', 'en')[0]).toEqual({ code: 'DE', via: 'Германия' })
    expect(searchCountries('Germ', 'ru')[0]).toEqual({ code: 'DE', via: 'Germany' })
    expect(searchCountries('Германия', 'ru')[0]).toEqual({ code: 'DE', via: null })
    expect(searchCountries('сша', 'ru')[0]).toEqual({ code: 'US', via: 'США' })
  })

  it('lists every country for an empty query, sorted by the UI-language name', () => {
    const ru = searchCountries('', 'ru')
    expect(ru).toHaveLength(COUNTRY_CODES.length)
    const names = ru.map((o) => countryName(o.code, 'ru'))
    expect([...names].sort((a, b) => a.localeCompare(b, 'ru'))).toEqual(names)
  })
})

describe('job geography as codes (plan 7.5)', () => {
  it('converts clear names, keeps unclear ones, drops repeats and blanks', () => {
    expect(normalizeGeography(['Germany', 'Армения', 'DE', ' ', 'Remote Europe', 'remote europe'])).toEqual([
      'DE',
      'AM',
      'Remote Europe',
      'remote europe'
    ])
    expect(normalizeGeography('DE')).toEqual([])
  })

  it('gives the prompt English names, and unclear entries as written', () => {
    expect(['DE', 'AM', 'Remote Europe'].map(geographyName)).toEqual(['Germany', 'Armenia', 'Remote Europe'])
  })
})
