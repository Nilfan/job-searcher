import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { DRIZZLE_MIGRATIONS, runDrizzleMigrations } from '../src/main/db/migrate'
import * as schema from '../src/main/db/schema'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-schema-'))
  db = new AppDb(join(dir, 'app.db'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const tables = Object.values(schema as Record<string, unknown>).filter(
  (x): x is SQLiteTable => x instanceof SQLiteTable
)
type Row = Record<string, unknown>
const all = (sql: string) => db.client.prepare(sql).all() as Row[]

describe('Drizzle schema matches the migrated database', () => {
  it('has the same tables', () => {
    const inDb = all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .map((r) => String(r.name))
      .filter((n) => n !== '__drizzle_migrations')
      .sort()
    expect(tables.map((t) => getTableConfig(t).name).sort()).toEqual(inDb)
  })

  for (const table of tables) {
    const config = getTableConfig(table)

    it(`${config.name}: same columns, types, NOT NULL and primary key`, () => {
      const inDb = all(`PRAGMA table_info(${config.name})`).map((c) => ({
        name: String(c.name),
        type: String(c.type).toLowerCase(),
        notNull: c.notnull === 1 || c.pk === 1,
        pk: Number(c.pk) > 0
      }))
      const compositePk = config.primaryKeys.flatMap((p) => p.columns.map((c) => c.name))
      const inSchema = config.columns.map((c) => ({
        name: c.name,
        type: c.getSQLType().toLowerCase(),
        notNull: c.notNull || c.primary || compositePk.includes(c.name),
        pk: c.primary || compositePk.includes(c.name)
      }))
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
      expect(inSchema.sort(byName)).toEqual(inDb.sort(byName))
    })

    it(`${config.name}: same foreign keys`, () => {
      const inDb = all(`PRAGMA foreign_key_list(${config.name})`)
        .map((f) => `${String(f.from)}→${String(f.table)}.${String(f.to)}`)
        .sort()
      const inSchema = config.foreignKeys
        .flatMap((fk) => {
          const ref = fk.reference()
          return ref.columns.map(
            (c, i) => `${c.name}→${getTableConfig(ref.foreignTable).name}.${ref.foreignColumns[i].name}`
          )
        })
        .sort()
      expect(inSchema).toEqual(inDb)
    })

    it(`${config.name}: same named indexes`, () => {
      const inDb = all(`PRAGMA index_list(${config.name})`)
        .map((i) => String(i.name))
        .filter((n) => !n.startsWith('sqlite_autoindex'))
        .sort()
      expect(config.indexes.map((i) => i.config.name).sort()).toEqual(inDb)
    })
  }
})

describe('migrations', () => {
  it('a new database gets the legacy schema v8 plus the Drizzle migrations, baseline excluded', () => {
    expect(db.schemaVersion).toBe(8)
    expect(db.appliedMigrations()).toEqual(Object.keys(DRIZZLE_MIGRATIONS).sort())
    expect(db.appliedMigrations().some((n) => n.endsWith('_baseline'))).toBe(false)
    expect(db.appliedMigrations().some((n) => n.endsWith('_drop_feedback_triggers'))).toBe(true)
  })

  it('removes the old feedback triggers; revisions are kept by the app', () => {
    expect(all(`SELECT name FROM sqlite_master WHERE type = 'trigger'`)).toEqual([])
  })

  it('reopening applies nothing again', () => {
    const before = db.appliedMigrations()
    db.close()
    db = new AppDb(join(dir, 'app.db'))
    expect(db.appliedMigrations()).toEqual(before)
  })

  it('an existing v7 database gets v8 and then the Drizzle migrations, triggers gone', () => {
    db.close()
    rmSync(join(dir, 'app.db'))
    new AppDb(join(dir, 'app.db'), { migrateTo: 7 }).close()
    db = new AppDb(join(dir, 'app.db'))
    expect(db.schemaVersion).toBe(8)
    expect(db.appliedMigrations()).toEqual(Object.keys(DRIZZLE_MIGRATIONS).sort())
    expect(all(`SELECT name FROM sqlite_master WHERE type = 'trigger'`)).toEqual([])
  })

  it('a failing Drizzle migration changes nothing (all or none)', () => {
    const before = db.appliedMigrations()
    const broken = {
      ...DRIZZLE_MIGRATIONS,
      '20991231000000_good': 'CREATE TABLE probe (a INTEGER);',
      '20991231000001_bad': 'THIS IS NOT SQL;'
    }
    expect(() => runDrizzleMigrations(db.orm, broken)).toThrow()
    expect(db.appliedMigrations()).toEqual(before)
    expect(all(`SELECT name FROM sqlite_master WHERE name = 'probe'`)).toEqual([])
  })
})
