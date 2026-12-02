import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { activeInterestAreas, interestAreaKey, parseAreaExamples } from '../src/shared/search/interest-areas'

let dir: string
let file: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-areas-'))
  file = join(dir, 'app.db')
  db = new AppDb(file)
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const area = (name: string, over: { description?: string; examples?: string[] } = {}) => ({
  name,
  description: '',
  examples: [],
  ...over
})

describe('Stage 4: interest areas stored by hand', () => {
  it('starts empty, adds a custom area switched on, without ratings or a model call', () => {
    expect(db.listInterestAreas()).toEqual([])
    const a = db.addInterestArea(
      area('  Developer   tools ', { description: ' IDEs ', examples: ['CI', ' ', 'ci', 'Linters'] }),
      null,
      new Date('2026-12-02T10:00:00Z')
    )
    expect(a).toMatchObject({
      name: 'Developer tools',
      description: 'IDEs',
      examples: ['CI', 'Linters'],
      origin: 'custom',
      suggestion: null,
      active: true,
      editedAt: null,
      createdAt: '2026-12-02T10:00:00.000Z'
    })
    expect(db.listInterestAreas()).toEqual([a])
  })

  it('refuses an empty name, too long values and duplicates (case, punctuation, switched-off included)', () => {
    expect(() => db.addInterestArea(area('   '))).toThrow('E:interestAreaEmpty')
    expect(() => db.addInterestArea(area('---'))).toThrow('E:interestAreaEmpty')
    expect(() => db.addInterestArea(area('x'.repeat(121)))).toThrow('E:interestAreaTooLong')
    expect(() => db.addInterestArea(area('A', { description: 'd'.repeat(501) }))).toThrow('E:interestAreaTooLong')
    expect(() => db.addInterestArea(area('A', { examples: Array.from({ length: 11 }, (_, i) => `e${i}`) }))).toThrow(
      'E:interestAreaTooLong'
    )
    const a = db.addInterestArea(area('Dev tools'))
    db.setInterestAreaActive(a.id, false)
    expect(() => db.addInterestArea(area('dev-TOOLS'))).toThrow('E:interestAreaExists')
    expect(db.listInterestAreas()).toHaveLength(1)
  })

  it('edits, switches off and on, and deletes; unknown ids are refused', () => {
    const a = db.addInterestArea(area('Observability'))
    const b = db.addInterestArea(area('Education'))
    db.updateInterestArea(a.id, area('Observability', { examples: ['Tracing'] }), new Date('2026-12-02T11:00:00Z'))
    expect(() => db.updateInterestArea(a.id, area('education'))).toThrow('E:interestAreaExists')
    expect(() => db.updateInterestArea(a.id, area(''))).toThrow('E:interestAreaEmpty')
    db.setInterestAreaActive(b.id, false)
    let list = db.listInterestAreas()
    expect(list[0]).toMatchObject({ examples: ['Tracing'], editedAt: '2026-12-02T11:00:00.000Z', active: true })
    expect(list[1].active).toBe(false)
    expect(activeInterestAreas(list).map((x) => x.name)).toEqual(['Observability'])

    db.setInterestAreaActive(b.id, true)
    db.deleteInterestArea(a.id)
    list = db.listInterestAreas()
    expect(list.map((x) => [x.name, x.active])).toEqual([['Education', true]])

    expect(() => db.updateInterestArea(999, area('X'))).toThrow('E:notFound')
    expect(() => db.setInterestAreaActive(999, true)).toThrow('E:notFound')
    expect(() => db.deleteInterestArea(999)).toThrow('E:notFound')
  })

  it('an edit without changes does not mark the area as edited', () => {
    const a = db.addInterestArea(area('Fintech', { examples: ['Payments'] }))
    db.updateInterestArea(a.id, area(' Fintech ', { examples: ['Payments'] }))
    expect(db.listInterestAreas()[0].editedAt).toBeNull()
  })

  it('keeps the original suggestion and basis of a generated area after an edit', () => {
    const suggestion = { name: 'Analytics tools', basis: 'Resume: complex tables and charts', examples: ['Dashboards'] }
    const a = db.addInterestArea(area(suggestion.name, { examples: suggestion.examples }), suggestion)
    expect(a).toMatchObject({ origin: 'generated', suggestion, editedAt: null, active: true })
    db.updateInterestArea(a.id, area('Data exploration tools', { examples: ['Notebooks'] }))
    const [after] = db.listInterestAreas()
    expect(after).toMatchObject({ name: 'Data exploration tools', origin: 'generated', suggestion })
    expect(after.editedAt).not.toBeNull()
  })

  it('survives a restart: records and their activity stay', () => {
    const a = db.addInterestArea(area('Cloud platforms'))
    db.addInterestArea(area('Developer tools'))
    db.setInterestAreaActive(a.id, false)
    const before = db.listInterestAreas()
    db.close()
    db = new AppDb(file)
    expect(db.listInterestAreas()).toEqual(before)
  })

  it('is counted and cleared with the preferences part, not with other parts', () => {
    db.addInterestArea(area('Developer tools'))
    expect(db.dataSummary().preferences.industries).toBe(1)
    db.clearAllPreferences()
    expect(db.listInterestAreas()).toEqual([])
  })
})

describe('interest area helpers', () => {
  it('keys ignore case, punctuation and spacing', () => {
    expect(interestAreaKey(' Dev-Tools ')).toBe(interestAreaKey('dev  tools'))
    expect(interestAreaKey('Инструменты  разработчиков')).toBe('инструменты разработчиков')
  })

  it('parses examples from lines and commas, without empty and repeated ones', () => {
    expect(parseAreaExamples('IDE plugins, CI dashboards\n\nci dashboards;Linters')).toEqual([
      'IDE plugins',
      'CI dashboards',
      'Linters'
    ])
  })
})
