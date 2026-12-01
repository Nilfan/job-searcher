# Job Searcher — Plan and Status

As of: 2026-12-01 (end of day 1). This is a snapshot before the project changes direction: §1 is what exists, §2 is the backlog of the current direction.

A local macOS app that searches for Senior Frontend roles through the official Codex SDK (ChatGPT sign-in, plan limits), stores what it finds in SQLite, and shows every result with evidence. Search runs by hand or on a schedule. Nothing is sent to employers automatically.

**State in one line:** the full loop works — resume and wishes → confirmed prompt → Codex search → validation → SQLite → Found / Dropped jobs, with statuses, dates and schedules. The user has run 3 real searches (2 completed). What is missing is mostly judgement on top of the stored data: deterministic rules and buckets, change tracking, re-checking stored jobs, compensation estimates, export, and packaging.

---

## 1. Done today

Each row was checked as stated in the last column. "Demo" = checked in the real window with the test adapter (`npm run dev:demo`), no Codex call. "Real" = checked with a signed-in Codex call.

| #   | What                                                                                                                                                                                                                                      | Checked by                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Project: git, npm, TypeScript, Vite + React, Electron (electron-vite), Vitest, Prettier, `.editorconfig`                                                                                                                                  | `npm run format:check && npm run typecheck && npm test && npm run build`                                                                                         |
| 2   | ChatGPT through the official `@openai/codex-sdk` (bundled CLI, no global install); test chat with streaming, stop, new chat                                                                                                               | Real: `npm run smoke` — answer, thread memory, **live web search works**                                                                                         |
| 3   | Explicit sign-in: the app has its own `CODEX_HOME`; “Sign in with ChatGPT” runs `codex login`; API-key login is refused; API-key env vars never reach Codex                                                                               | Tests (real CLI on an empty home → signed out); demo window                                                                                                      |
| 4   | Model and reasoning-level picker from the Codex catalog (`codex debug models`)                                                                                                                                                            | Tests (catalog parser); real catalog read                                                                                                                        |
| 5   | Search request: typed input (`request.ts`), one zod schema → TS types + strict JSON Schema for `outputSchema` + validation (`result.ts`); prompt builder                                                                                  | Tests (schema strictness, prompt content); `npm run search:preview`                                                                                              |
| 6   | Search run: one new Codex thread per run, validation + one repair call, company-list rule, dedup by ATS ID / normalized URL, SQLite storage, raw output kept                                                                              | Tests (valid / invalid / repaired / failed twice / usage limit / cancel / busy); demo; **real runs by the user**                                                 |
| 7   | UI with left menu: Search, Found jobs, Dropped jobs, Schedule, About me & resume, Chat (test); EN/RU interface, settings dialog (language)                                                                                                | Demo (screenshots)                                                                                                                                               |
| 8   | Found jobs table: link, stack, country fit, status (New / Applied / Interview / Rejected / Not suitable), Applied and Rejected dates (auto on status, editable), details with evidence; unsuitable hidden unless ticked                   | Tests (date rules, statuses); demo                                                                                                                               |
| 9   | Dropped jobs: reason tag + one sentence, description, stack, seen N×; “Add to jobs” (marked “added manually, not verified”); duplicates not kept                                                                                          | Tests; demo; migration of the user’s 7 old dropped jobs on a DB copy                                                                                             |
| 10  | About me & resume: upload PDF / TXT / MD → text extracted → **editable text** (saved text is what the prompt uses); text without a file; countries, salary (optional), currency (required), wishes                                        | Tests; demo; PDF extraction on a generated PDF                                                                                                                   |
| 11  | Prompt confirmation: a manual search shows the exact prompt (size, model) and starts only after “Send and start search”; exactly that text is sent; each run stores its prompt                                                            | Tests (same text sent, stale / reused / expired preview refused); demo                                                                                           |
| 12  | Schedule: unlimited plans — on dates / weekly / every 2 weeks, time, on/off; one search when plans coincide; one catch-up after a missed launch; skipped if a search ran in the last 2 h unless “run anyway”; manual search never limited | Tests with a fake clock; demo (create / edit / disable / delete, EN + RU)                                                                                        |
| 13  | “Search in progress” badge over every section; menu bar icon; closing the window hides it and the app keeps running; single instance                                                                                                      | Demo (hide on close, second launch shows the window); menu bar click itself not automated                                                                        |
| 14  | Demo mode in its own data folder (`job-searcher-demo`), safe to run next to the real app                                                                                                                                                  | Demo                                                                                                                                                             |
| 15  | SQLite migrations v1 → v6 with data kept (statuses, dates, schedules, dropped jobs, prompts, resume edits)                                                                                                                                | Tests on an old-format DB; each step also run on a copy of the user’s DB                                                                                         |
| 16  | Plan usage bars next to the model picker (5-hour / weekly, % used, reset time), warning icon at ≤ 10% left, red when used up or blocked; read from `codex app-server` `account/rateLimits/read` (experimental)                            | Tests (parser, thresholds, JSON-RPC with a fake server); real `app-server` handshake on an empty home; demo screenshot. **Not yet read with the user's sign-in** |
| 17  | Bottom of the menu reordered (model → plan usage → sign-in at the very bottom; sign-in panel red when signed out) and collapsible into one line (status dot, model, usage warning, large chevron); collapse state remembered              | Demo (screenshots of both states, state kept after restart); the signed-in layout not seen live                                                                  |

Tests: 80 passing (`npm test`), typecheck, Prettier and build pass. Nothing is committed to git yet. Real usage so far (from a copy of the user's DB): 3 manual Codex searches (2 completed), 4 found and 15 dropped jobs, 1 schedule.

---

## 2. What is left

Ordered by value. Every item ends with a check that can pass or fail.

### 2.1 Compensation estimate for a job (new)

**Why:** most German postings have no salary range, so “≥ €100k” cannot be judged from the posting alone. The app needs an approximate figure, clearly separated from what the employer published.

**What the check returns, per job and per country of the user:**

| Field              | Meaning                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `basis`            | `posted_range` / `company_guide` / `employee_data` / `market_reference` / `insufficient` — the strongest source found         |
| `base` and `tc`    | low–high, currency, per year, gross; base and total compensation never mixed                                                  |
| `country`, `level` | the country and seniority the figure is for (a US figure is never used for Germany or Armenia)                                |
| `confidence`       | `high` (posted range) / `medium` (company guide or several employee data points) / `low` (one data point or market reference) |
| `sources[]`        | URL, short quote, checked date — every figure has one                                                                         |
| `meetsTarget`      | computed by the **app**, not the model: `yes` / `no` / `unclear` against the user’s minimum and currency                      |

**Rules (deterministic, in the app):**

- A posted range always wins; an estimate is never shown as the job’s range.
- Base is compared with the minimum; TC alone gives `unclear`, not `yes`.
- Auto-generated aggregator estimates are not evidence; employee-reported points are, with their count.
- Other currencies are converted with the ECB daily reference rate (fetched by the app, cached per day, date shown); no rate → `unclear`.
- `€100k` inside a range is `unclear` unless the lower bound is ≥ €100k.

**How it runs:** first on demand — “Estimate compensation” on a row in Found jobs, one focused Codex call for that job, prompt shown for confirmation like a search. Later, optionally, automatically for new jobs without a posted range (counts against plan limits).

**Where it shows:** a “Compensation” column in Found jobs: `€95–110k base · posted range` or `≈ €85–100k base · employee data (3) · low`, plus a target badge (meets / below / unclear). History kept in a `compensation_checks` table.

**Check:**

- Unit tests: posted range beats estimates; TC-only → `unclear`; US figure for a German role rejected; aggregator estimate rejected; currency conversion with a fixed rate; range straddling €100k → `unclear`; no data → `insufficient`.
- Fake adapter: button → confirmation → stored → column shows the value and the source.
- One confirmed real check on a stored job, with every figure linked to a source.

### 2.1a Use plan usage in decisions

The bars only inform for now. Next: show the current usage in the prompt confirmation dialog; let the scheduler skip a launch with the reason “limit used up until …” when Codex reports use is blocked; record the change in usage per search to show an approximate cost of one search.

**Check:** scheduler test with a fake “blocked” snapshot → skipped with that reason; one real read with the user's sign-in shows the same numbers as the Codex app.

### 2.2 Deterministic rules and buckets

The model’s `suggestedBucket` is advisory and not shown yet. The app should compute: `ready_to_apply` / `needs_answer` / `watch` / `excluded` / `liveness_unconfirmed`, from country fit, work authorization (existing right to work vs sponsoring), salary or compensation estimate, liveness, frontend share and excluded role types. Shown as a column and a filter, with the reasons, not a single score.

**Check:** unit tests for each rule in the brief (base vs TC, “Remote EMEA” ≠ Armenia, German office ≠ role in Germany, no relocation package ≠ no sponsoring, 403 ≠ closed, Staff/Vue-only/iGaming excluded); a demo run puts demo jobs into the expected buckets.

### 2.3 Change tracking and reposts

Store description snapshots and events: new, seen, description changed, money changed, location changed, closed, reappeared, possible repost (new ATS ID, same company + similar title and text). Merge one role posted in several locations.

**Check:** unit tests for each event; a history list per job in the details.

### 2.4 Re-checking stored jobs

Re-verify open jobs by priority (oldest check first), without a full new search: is it still open, did salary or location change. “Closed” only with positive evidence. Optionally read public ATS JSON (Greenhouse, Lever, Ashby) directly in the app.

**Check:** fake adapter: an open job becomes closed only with a “no longer accepting” quote; a 403 keeps it “not confirmed”.

### 2.5 Company list in the UI

Edit companies and their status/reason (rejected, excluded, known, needs clarification); “Exclude company” from a job row with a reason; Ukraine-ties result per company with date (confirmed / no evidence found / could not verify).

**Check:** excluding a company drops its jobs from the next run (test); edits survive a restart.

### 2.6 Report and export

After a run: a short report (new matching jobs, significant changes, counts of dropped and unconfirmed with reasons, check dates, direct links). Export as Markdown and JSON.

**Check:** export contains only new or changed items and no auth data (test searches for token-like strings).

### 2.7 Prompt and criteria editing

- Edit the prompt in the confirmation dialog before sending (the user asked for this as a later step); the edited text is stored with the run.
- Move the hard-coded rules (`DEFAULT_CRITERIA`: roles, frameworks, excluded types and domains, “never claim”) into an editable settings page.

**Check:** the edited prompt is exactly what the adapter receives (test); a changed rule appears in the next prompt.

### 2.8 Packaging and start at login

Build a `.app` (electron-builder), so the app does not depend on a terminal; “Open at login” option, so scheduled searches survive a reboot.

**Check:** the `.app` starts from Finder, hides to the menu bar on close, and runs a scheduled search after a reboot.

### 2.9 Housekeeping

- First git commit (nothing is committed yet).
- Persist the progress log of each run (now only shown live).

---

## 3. Known limits

- Scheduled searches run only while the app is open (`npm run dev` / later the `.app`).
- Codex usage-limit and network errors are recognized by message text (not documented by Codex); covered by tests, not seen live yet.
- `codex debug models` is a CLI debug command; if it changes, the model list is empty and Codex’s default model is used.
- A real search costs plan usage: the prompt is about 9 KB plus a 6.5 KB answer schema, plus the pages Codex reads.
- `node:sqlite` prints an “experimental” warning in Node; it works on Electron’s Node 24.
- The menu bar icon and native dialogs (file picker, confirmations) were not clicked automatically; check them by hand.

---

## 4. How it is built (reference)

```
React UI (renderer, sandboxed) ── window.api (preload, IPC) ──▶ Electron main process
                                                                  ├─ CodexAuth / models / rate limits (bundled Codex CLI, own CODEX_HOME)
                                                                  ├─ SearchService: preview → confirm → Codex thread
                                                                  │    → zod validation (+1 repair) → company rule → SQLite
                                                                  ├─ Scheduler (30 s tick, 2-hour rule, catch-up)
                                                                  ├─ AppDb (node:sqlite, migrations v1–v6)
                                                                  └─ Tray (menu bar), single instance
```

| Area     | Files                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| Codex    | `src/main/codex-cli.ts`, `auth.ts`, `models.ts`, `codex-chat.ts`, `search/adapters.ts` (Codex + test adapter)       |
| Search   | `src/shared/search/request.ts`, `result.ts`, `src/main/search/prompt.ts`, `service.ts`, `defaults.ts`, `dropped.ts` |
| Schedule | `src/main/schedule-rules.ts`, `scheduler.ts`                                                                        |
| Limits   | `src/main/rate-limits.ts`, `src/renderer/src/components/UsageLimitsPanel.tsx`, `SidebarAccount.tsx`                 |
| Storage  | `src/main/db.ts` — tables `profile`, `companies`, `search_runs`, `jobs`, `run_jobs`, `dropped_jobs`, `schedules`    |
| UI       | `src/renderer/src/App.tsx`, `sections/*`, `components/*`, `i18n.tsx`                                                |

**Security:** Codex runs read-only in an empty folder with live web search; the prompt marks web content as untrusted; the model returns data only (no SQL, no shell); all SQL uses bound parameters; credentials stay in Codex storage and never reach the app, logs or exports; the renderer has no Node access and a strict CSP.

**Data:** `~/Library/Application Support/job-searcher/` (real), `…/job-searcher-demo/` (demo).
