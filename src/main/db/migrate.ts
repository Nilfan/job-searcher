import type { DatabaseSync } from 'node:sqlite'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { readMigrationsFromRecord } from 'drizzle-orm/migrator.utils'
import { migrateSync } from 'drizzle-orm/sqlite-core/async/session'
import { LEGACY_MIGRATIONS, LEGACY_VERSION } from './legacy'

/**
 * Drizzle migrations, bundled into the app at build time (no migrations folder needed at runtime).
 * Keyed by folder name, e.g. "20261201152138_drop_feedback_triggers". The baseline only records schema v8
 * for drizzle-kit and is never run: the frozen legacy migrations already built that schema.
 */
const FILES = import.meta.glob<string>(['../../../drizzle/*/migration.sql', '!../../../drizzle/*_baseline/**'], {
  query: '?raw',
  import: 'default',
  eager: true
})

export const DRIZZLE_MIGRATIONS: Record<string, string> = Object.fromEntries(
  Object.entries(FILES).map(([path, sql]) => [path.split('/').at(-2)!, sql] as const)
)

/** Frozen versions 1–8 on PRAGMA user_version, one transaction each; foreign keys are off while tables are rebuilt. */
export function runLegacyMigrations(client: DatabaseSync, target = LEGACY_VERSION): void {
  const current = Number((client.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)
  if (current >= target) return
  for (let version = current; version < target; version++) {
    client.exec('BEGIN')
    try {
      const migration = LEGACY_MIGRATIONS.at(version)!
      if (typeof migration === 'string') client.exec(migration)
      else migration(client)
      client.exec(`PRAGMA user_version = ${version + 1}`)
      client.exec('COMMIT')
    } catch (e) {
      client.exec('ROLLBACK')
      throw e
    }
  }
}

/** Drizzle migrations not yet recorded in __drizzle_migrations, all in one transaction. */
export function runDrizzleMigrations(db: NodeSQLiteDatabase, migrations = DRIZZLE_MIGRATIONS): void {
  // `session` is public at runtime but not in the driver's types; bun-sqlite's own migrator does the same call.
  const { session } = db as unknown as { session: Parameters<typeof migrateSync>[1] }
  migrateSync(readMigrationsFromRecord(migrations), session, {})
}

/** Fails when a migration left a foreign key pointing nowhere. */
export function checkForeignKeys(client: DatabaseSync): void {
  const broken = client.prepare('PRAGMA foreign_key_check').all()
  if (broken.length) throw new Error(`Database migration left ${broken.length} broken references`)
}
