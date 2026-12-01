-- Feedback revisions are now bumped by the app (src/main/db/index.ts), in the same transaction as the change.
-- SQLite triggers would be lost silently whenever drizzle-kit rebuilds a table, so they are removed here.
DROP TRIGGER IF EXISTS companies_feedback_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS companies_feedback_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS companies_feedback_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS jobs_feedback_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS jobs_feedback_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS jobs_feedback_delete;
