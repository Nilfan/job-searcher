# Directed search — Stage 1: data schema (v8)

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 1.

Schema version 8 adds the data that the later stages use. It is one migration that runs in one transaction. It contains no network calls and no imports from files. Stage 1 adds no UI.

- Migration: `src/main/db.ts`, `SCHEMA_V8` plus a data step.
- JSON column schemas and enums: `src/shared/search/records.ts`.
- Brief built from stored findings: `src/main/search/brief.ts`.

## 1. Tables

| Table / columns                                           | Holds                                                                                                                                                                           | Notes                                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `companies` (rebuilt)                                     | Company card: website, product, industry, product type, `facts_json` (tasks, stack with confirmation, hiring geography, sources, unknowns), note, rating 1–4, origin, demo flag | `status` is now optional (NULL = not on the status list). Ids, statuses and reasons are kept. Old rows get origin `legacy_list` |
| `jobs.company_id`                                         | Stable link to a company                                                                                                                                                        | `jobs.company` keeps the old display name                                                                                       |
| `jobs.rating`, `note`, `feedback_updated_at`              | User interest, 1–5 or NULL, and the reason                                                                                                                                      | Separate from `user_status` (the application status)                                                                            |
| `jobs.validity`, `validity_reason`, `validity_checked_at` | Whether the posting is real and current                                                                                                                                         | Values: `unchecked`, `open`, `unconfirmed`, `closed`, `wrong_location`, `duplicate`, `source_unavailable`                       |
| `jobs.brief_json`, `brief_updated_at`                     | Compact job brief (`JobBrief`) with sources and `unknowns`                                                                                                                      | Salary is not part of the brief                                                                                                 |
| `salary_facts`                                            | One amount per row: kind, component (base / bonus / equity / TC / B2B), min, max, currency, period, country, level, sources, quote, date, confidence, origin                    | Linked to a job or a company                                                                                                    |
| `feedback_revisions`                                      | One counter per profile kind (`company`, `job`)                                                                                                                                 | Bumped by triggers, see §3                                                                                                      |
| `preference_profiles`                                     | Versioned company or job profile: content, source refs, snapshot, input revision, model                                                                                         | `UNIQUE (kind, version)`                                                                                                        |
| `industries`                                              | Model suggestions and the user's own entries: explanation, examples, `selected`                                                                                                 |                                                                                                                                 |
| `research_series`, `search_runs.series_id`                | A series of research runs                                                                                                                                                       | Old runs have `series_id = NULL`, which means archive                                                                           |
| `search_directions`                                       | Direction of one run: mode, the three source switches, the profile versions used, industries snapshot, custom text, brief, plan                                                 | `run_id` is nullable, so a direction can be prepared before its run starts                                                      |
| `research_steps`                                          | Saved stages of a run (plan → discovery → verification → salary → ranking): queries, sources, entities, result, error, `exhausted`                                              |                                                                                                                                 |
| `job_assessments`                                         | Model view of a job, in three separate parts: interest, constraint fit, confirmation; plus reasons, components and version                                                      | Never written into `jobs.rating`                                                                                                |

### Enforced in the schema

- Ratings: `rating IN (1,2,3,4)` for companies, `IN (1,2,3,4,5)` for jobs. Fractions and out-of-range values fail. NULL means not rated.
- Each enum column has a `CHECK` built from the same constants as the TypeScript types (`sqlIn()`).
- Foreign keys:
  - `jobs.company_id → companies`;
  - salary facts and assessments → jobs, with cascade delete;
  - directions → runs and profiles;
  - steps → runs and directions.
- Indexes on every new foreign key, and on `companies.status` for status-list rows.

### Enforced in code

- `setCompanyRating` / `setJobRating` reject invalid values (`E:badRating`).
- `setJobValidity` rejects unknown values (`E:badValidity`).
- Empty notes are stored as NULL.

## 2. Data step of the migration

For every existing job, using only its stored `finding_json`:

- **Company link.** Exact match on the normalized name only: legal suffixes and punctuation are ignored. If no company matches, one is created with origin `search` and no list status. "Peec AI GmbH" links to "Peec AI", never to "Peak AI".
- **Brief.** Built by `briefFromFinding()`:
  - role, locations, stack, product domain;
  - the user scenario as a frontend task;
  - frontend share with its evidence;
  - the requirements the search compared;
  - sources.

  Level, team, responsibilities, autonomy and conditions are left unknown and listed in `unknowns`.

- **Validity.** Taken from the finding's liveness: `open_confirmed` → `open`, `closed` → `closed`, anything else → `unconfirmed`.
- **Salary facts.** Copied one-to-one from the finding's salaries. `level` and `confidence` stay NULL because the finding doesn't contain them.
- **No stars.** Ratings and notes are never created. Model buckets and the `not_suitable` / `rejected` statuses do not become stars.

The same rules run whenever a search stores or re-stores a job (`upsertJob` → `applyFinding`). Only model-side columns are refreshed. Rating, note, status and dates are never touched, and an existing company link is kept.

## 3. Revisions and stale profiles

> **Changed after Stage 1:** schema v8 created SQLite triggers for this. With the move to Drizzle (`docs/DATABASE.md`), the Drizzle migration `drop_feedback_triggers` removes them, and `AppDb` now bumps the counter itself, in the same transaction as the change. A table rebuild by drizzle-kit would drop triggers silently. The rules below are unchanged, except deletion: no code deletes rated records yet, and when that is added it must bump the counter too.

`feedback_revisions` is bumped on these changes:

| Kind    | Bumps on                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| company | Rating or note changes; a rated or noted company changes its name, product, industry, product type or facts; a rated or noted company is inserted or deleted |
| job     | Rating or note changes; a rated or noted job changes its title or brief; a rated or noted job is inserted or deleted                                         |

The application status, validity and list status do not bump the counter. Closed rated jobs stay in the job profile as examples.

Stage 3 stores `input_revision` with each profile. A profile is outdated when `input_revision ≠ feedbackRevision(kind)`. Reading the revision before and after a model call shows whether the data changed during the call.

## 4. Seeds

The app no longer seeds companies:

- **Existing databases** keep their whole status list.
- **New databases** start with an empty list. The old `DEFAULT_COMPANIES` constant was removed; tests use their own `LEGACY_COMPANIES` fixture.
- **Removed entries stay removed.** The profile row is still created when missing. Since companies are never re-inserted on start, an entry removed from the list no longer comes back.

`setCompanyListStatus(name, status | null, reason)` is the DB-level way to edit the list. The UI for it comes in Stage 2.

## 5. Verification

- **Tests:**
  - `tests/schema-v8.test.ts` covers migration of a realistic v7 database, linking, briefs, salaries, no stars, archive runs, reopening, full rollback on failure, rating limits, independent feedback, and the revision triggers.
  - `tests/search-contracts.test.ts` covers v6 → v8.
- **Copies of the real databases.** Copies of the app's real and demo databases were migrated from v6 to v8 in a scratch folder; the originals were not touched.
  - Unchanged: job ids, statuses, dates, run links, runs, dropped jobs, schedules, resume, and the 19 list entries (7 on the blacklist).
  - Added: every job linked to a company and given a brief; no broken foreign keys; no ratings created.
  - Reopening does not migrate again.
- **Project checks:** `npm test` (114 passed), `npm run typecheck`, `npm run format:check` and `npm run build` all pass.

The real databases migrate on the next app start.
