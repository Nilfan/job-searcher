# Directed search — Stage 0: contracts of the existing app

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 0. Records how the app works today, which rules later stages must keep, and what Stage 0 changed.

## 1. Search path today

### Manual run

1. **Profile.** The renderer's profile page edits the resume, preferences, and (new) search rules. These go through `profile:*` IPC (`src/main/index.ts`) into the single `profile` row (`src/main/db.ts`).
2. **Preview.** `search:preview` → `SearchService.preview()` (`src/main/search/service.ts`):
   - `checkReady()` requires sign-in (Codex adapter only), a resume or wishes, and at least one country.
   - `buildPrompt()` reads resume, preferences, criteria, the whole company list, and every stored job.
   - The prompt is kept in memory with an id, its creation time, and the last run id.
3. **Confirm.** `search:start(previewId)` → `run()` → `takePreview()`:
   - It accepts only the latest preview, younger than 30 minutes, with no run since.
   - It sends exactly the previewed text.
   - It does **not** detect changes to the profile or rules after the preview. That belongs to Stage 5.
4. **Codex.** `adapter.startSession({ web: 'live' })` opens one new thread per run, with no memory of earlier runs. `ask()` streams events and returns the final agent message.
5. **Validation.** `parseSearchOutput()` checks the answer against the strict zod schema (`src/shared/search/result.ts`). If it fails, the same thread gets one repair ask. If that also fails, the run is `failed`, the raw output is kept, and nothing is stored.
6. **Storage.** For each job:
   - A blacklisted company → the job is moved to the dropped list with its full finding.
   - Otherwise `upsertJob()` runs.

   Rejected candidates go to `recordDropped()`; `already_seen` is skipped. `finishRun()` saves the notes, queries, rejected list and raw output.

7. **UI.** A `search_finished` event goes to every window.

### Scheduled run

`Scheduler.tick()` (`src/main/scheduler.ts`) calls `search.run(onProgress, 'schedule')` with no preview. It builds the prompt itself through the same `buildPrompt()`, so manual and scheduled runs share the same rules. The existing scheduler rules stay as they are:

- one active search at a time;
- several plans due at once → one run;
- catch-up once after the app was closed;
- skip if a search started in the last 2 hours, unless `runIfRecent`;
- no retries; the reason is recorded on the schedule.

### Failure paths

- **Cancel or timeout (30 min):** the run becomes `cancelled` / `failed` with a code.
- **App closed mid-run:** `markInterruptedRuns()` on the next start sets it to `interrupted`.
- **Partial results:** none are saved. A run stores either everything or nothing. Stage 6 must change this.

## 2. Verified behaviour (with tests)

| Behaviour                                                                           | Where                                   | Test                                                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------- |
| Migrations v1–v7 run in order, one transaction each, with a foreign-key check after | `AppDb.migrate`                         | `statuses-i18n.test.ts` (old DB → v7), `search-contracts.test.ts` (v6 → v7) |
| Job identity: same ATS provider + ID, or same normalized URL                        | `upsertJob`, `normalizeUrl`             | `db-service.test.ts`                                                        |
| A job found again keeps the user status and dates; only model fields are refreshed  | `upsertJob`                             | `db-service.test.ts`, `statuses-i18n.test.ts`                               |
| Status dates are never overwritten automatically                                    | `setJobStatus`                          | `statuses-i18n.test.ts`                                                     |
| Blacklisted companies are never stored as jobs                                      | `SearchService.run` + `isBlacklisted`   | `db-service.test.ts`, `search-contracts.test.ts`                            |
| A "known" company may still yield a new job; similar names are not merged           | `companyStatus` (exact normalized name) | `search-contracts.test.ts`                                                  |
| Dropped jobs persist across runs and can be restored without inventing data         | `recordDropped`, `restoreDropped`       | `dropped.test.ts`                                                           |
| A manual run sends exactly the confirmed prompt                                     | `preview` / `takePreview`               | `prompt-preview.test.ts`                                                    |
| Search rules come only from the database                                            | `buildPrompt` → `db.getCriteria()`      | `search-contracts.test.ts`                                                  |
| An offline session cannot use web search                                            | `sessionThreadOptions`, event guard     | `search-contracts.test.ts`                                                  |

Checks run after Stage 0:

- `npm test`: 98 passed.
- `npm run typecheck`: clean.
- `npm run format:check`: clean.
- `npm run build`: succeeds.

A real Codex run was **not** performed (see §6).

## 3. Rules: source and kind

Before Stage 0, `DEFAULT_CRITERIA` was applied silently on every search. It is now stored in `profile.criteria_json` and edited on the profile page:

- **New database:** gets the original rules.
- **Migration v7:** writes the same rules into an existing profile, so the next search behaves the same.
- **A missing or cleared rule:** means "no rule". `normalizeCriteria()` never fills in defaults.

| Rule                                      | Kind         | Source in settings                                                     | Applied by                                                     |
| ----------------------------------------- | ------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| Countries, judged one by one              | Hard         | `preferences.countries`                                                | Prompt; `needCountry` blocks a search with none                |
| Required frameworks (any of)              | Hard         | `criteria.hard.requiredFrameworksAnyOf`                                | Prompt                                                         |
| Excluded seniority / role types / domains | Hard         | `criteria.hard.excluded*`                                              | Prompt                                                         |
| Exclude Ukraine-linked companies          | Hard         | `criteria.hard.excludeUkraineLinkedCompanies`                          | Prompt                                                         |
| Never claim (beyond the resume)           | Hard         | `criteria.hard.mustNotClaim` + fixed rule "only facts from the resume" | Prompt                                                         |
| Company blacklist                         | Hard         | `companies.status` ∈ `rejected`, `excluded`                            | Prompt **and** app code (`isBlacklisted`)                      |
| Already stored jobs                       | Hard (dedup) | `jobs` table                                                           | Prompt **and** `upsertJob` identity                            |
| Preferred roles, non-senior titles OK     | Soft         | `criteria.soft.*`                                                      | Prompt (ranking only)                                          |
| Interesting domains                       | Soft         | `criteria.soft.interestingDomains`                                     | Prompt (ranking only)                                          |
| Desired salary                            | Soft         | `preferences.minSalary`, `currency`                                    | Prompt; an unknown salary is explicitly not a reason to reject |
| Free-text wishes                          | Soft         | `preferences.wishes`                                                   | Prompt (as data)                                               |

**Hard rules enforced by code today:** the blacklist and dedup only. All other hard rules depend on the model following the prompt. Stage 8 should add deterministic checks where the data allows (countries, frameworks), and keep "does it fit the rules" separate from "how interesting is it".

## 4. Company list statuses

The existing `companies` table is a status list, not a company card.

| Status                | Meaning                                                                                 | Blacklist? |
| --------------------- | --------------------------------------------------------------------------------------- | ---------- |
| `rejected`            | The user was rejected there                                                             | **Yes**    |
| `excluded`            | Excluded by the user or by a rule (e.g. Ukraine ties)                                   | **Yes**    |
| `known`               | Already on the user's list; only a _new_ role is reported, marked `companyAlreadyKnown` | No         |
| `needs_clarification` | Ambiguous name; never merged with similar names (e.g. Peec AI vs Peak AI)               | No         |

This is codified as `BLACKLIST_STATUSES` and `isBlacklisted()` in `src/shared/search/request.ts`. A future low company rating must never write to this list (plan §3.3).

## 5. Context of a new research series

- **Old runs stay as archive.** `search_runs`, with their queries and notes, are not deleted, and they are not used as direction history for the new series. Stage 1 introduces an explicit series, and the old runs belong to none.
- **Stored jobs are used for dedup only.** All jobs in the database count toward "already seen" (locally, over the whole DB). They do not become preferences. User stars from Stage 2 are the only preference input.
- **Seeded `known` companies keep their status meaning only.** `DEFAULT_COMPANIES`, from earlier selections, still means "not new". It is not a preference source and not a seed for directions.
- **Model judgements are not user ratings.** Model buckets and the `not_suitable` / `rejected` statuses are never converted into stars.

## 6. Codex: switching web access off

The SDK has per-thread options, which the CLI receives as `--config` flags:

- `webSearchMode: 'disabled'` → `web_search="disabled"`;
- `networkAccessEnabled` → `sandbox_workspace_write.network_access`;
- `sandboxMode`.

Stage 0 added `SessionOptions { web: 'live' | 'off' }` to `ResearchAdapter.startSession()`:

- **`off` settings:** `OFFLINE_THREAD_OPTIONS` sets web search disabled, network off and a read-only sandbox. They are applied over the base options, so the base `webSearchMode: 'live'` cannot leak through.
- **Event guard:** in `off` mode, any `web_search` or `mcp_tool_call` event aborts the session with `E:offlineToolUsed`, so a misconfiguration fails loudly instead of silently using outside data.
- **Job search:** it uses `web: 'live'`. The chat keeps its own live thread.

Still open:

- **MCP servers.** The app's private `CODEX_HOME` has no `config.toml` written by the app, so no MCP servers are configured. If one were added by hand, the event guard is the only defence. Stage 3 may also pass an empty MCP config explicitly.
- **Real Codex check.** Plan §5 requires confirming with a real Codex call that `web_search="disabled"` really removes the tool. That call uses the user's ChatGPT plan, so it needs the user's go-ahead. Do it when Stage 3 has a real offline task.

## 7. Issues found for later stages

1. **Seeds run on every database open** (`INSERT OR IGNORE`). A company the user deletes (once deletion exists) would come back on the next start. Stage 1 must seed only a brand-new database, or record that seeding was done. **Resolved in Stage 1** (`docs/DIRECTED-SEARCH-STAGE1.md`): companies are no longer seeded.
2. **`jobs.company` is free text**, with no company id. Stage 1 links jobs to companies, keeping the old display names. **Resolved in Stage 1** (`docs/DIRECTED-SEARCH-STAGE1.md`): `jobs.company_id`.
3. **The prompt includes the whole company list and every stored job.** It grows without limit. Stage 6 bounds it, and keeps full dedup and blacklist checks local.
4. **`maxJobs` is fixed at 5.** It mixes the result size with the research budget. Stage 6 separates them.
5. **The preview does not notice changes to the profile or rules.** Only time and new runs invalidate it. Stage 5 ties the preview to a snapshot of its inputs.
6. **A run saves all or nothing.** There is no partial progress after cancel or crash. Stage 6 adds saved steps.
7. **Hard rules other than the blacklist and dedup are prompt-only** (see §3).
8. **`upsertJob` clears `added_manually`** when a search finds the job again. This is intended: the job is verified again.

## 8. Extension points

| Need                 | Extend                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| New tables / columns | Append to `MIGRATIONS` in `src/main/db.ts`; never edit old entries                                                         |
| New stored settings  | `profile` row (single user) or new tables; validate in main (`normalizeCriteria` pattern)                                  |
| Offline model tasks  | `adapter.startSession({ web: 'off' })` + own zod schema + repair-once pattern from `SearchService.run`                     |
| New IPC              | `src/main/index.ts` handler → `src/preload/index.ts` → `AppApi` in `src/shared/types.ts`                                   |
| New UI               | FSD slices in `src/renderer/src` (`features/edit-search-rules` is the latest example); EN/RU keys in `shared/i18n/locales` |
| New error codes      | `ERROR_CODES` in `src/shared/errors.ts` + `errors.<code>` in both locales                                                  |
