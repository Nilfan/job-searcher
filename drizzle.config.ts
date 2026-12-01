import { defineConfig } from 'drizzle-kit'

/**
 * `npm run db:generate -- --name <what_changed>` writes a migration for changes in src/main/db/schema.ts.
 * The first migration (`*_baseline`) only records schema v8 for drizzle-kit; the app never runs it
 * (the frozen migrations in src/main/db/legacy.ts build that schema).
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './drizzle'
})
