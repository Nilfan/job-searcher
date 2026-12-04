# Job Searcher

A local macOS app that searches for job openings with ChatGPT models through the official Codex SDK, using your ChatGPT subscription — no API key, no unofficial ChatGPT APIs, no browser automation. It stores what it finds in a local SQLite database, shows every job with its evidence, and can search on a schedule. It never applies or writes to employers.

Status and what is next: [docs/PLAN.md](docs/PLAN.md).

## Requirements

- macOS (tested on Apple Silicon), Node.js ≥ 20 (tested with 25.2.1)
- A ChatGPT plan that includes Codex

## Install and run

```bash
npm install          # postinstall also downloads the Electron binary
npm run dev          # the app, with hot reload
npm run dev:demo     # DEMO: test adapter instead of Codex, separate data folder, no plan usage
npm run build && npm start   # production build
```

The Codex CLI comes bundled with `@openai/codex-sdk`; no global install is needed.

## First steps

1. **Sign in** — bottom of the left menu → **Sign in with ChatGPT**. The app runs the official `codex login`; your browser opens the OpenAI sign-in page. When it is done, the panel turns green.
2. **About me & resume** — upload your resume (PDF, TXT or MD). Its text is extracted into an editor: fix what the parser got wrong, rewrite anything, **Save text**. Set countries, desired salary (optional), currency and free-text wishes.
3. **Search** → **Start search** → check the prompt → **Send and start search**.
4. Work with the results in **Found jobs** and **Dropped jobs**; add **Schedule** plans if you want regular searches.

## Sections (left menu)

| Section               | What it does                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Search**            | **Start search** builds the prompt from your resume, wishes, the company exclusion list and already found jobs, and shows the **exact prompt** (size, model) before anything is sent. Only **Send and start search** sends it — exactly that text. Then: progress, the run summary, the jobs of this run (“found first” / “seen before”), dropped candidates, and “Show the prompt of this run”.      |
| **Found jobs**        | Every job from past searches as a table: link, approximate stack, country fit, **Status** (New / Applied / Interview / Rejected / Not suitable), **Applied** and **Rejected** dates, details with evidence (salary, work authorization, frontend share, experience match and gaps, ties to Ukraine, liveness). Filters by status; unsuitable jobs are hidden unless “Show unsuitable jobs” is ticked. |
| **Dropped jobs**      | Jobs a search found but dropped: link, short description, locations, stack, the reason (tag + one sentence), last seen and how many times. **Add to jobs** moves one into Found jobs, marked “added manually, not verified”. A job dropped again is updated, not duplicated.                                                                                                                          |
| **Schedule**          | Any number of plans: _On dates_ (one or more days), _Weekly_ or _Every 2 weeks_ (chosen weekdays), a time of day, on/off, “run anyway if a search ran in the last 2 hours”. Each plan shows its next launch and what happened last time.                                                                                                                                                              |
| **About me & resume** | Resume upload → editable text (this exact text goes into the prompt; a new upload replaces it after asking), or text written without a file. Countries, salary, currency, wishes.                                                                                                                                                                                                                     |
| **Chat (test)**       | A plain chat to check that the subscription works.                                                                                                                                                                                                                                                                                                                                                    |

The **gear** next to the app name opens Settings: interface language (English by default, or Russian). The model writes the free-text fields of search results in that language.

### Bottom of the menu

Top to bottom: **model and reasoning level** → **plan usage** → **sign-in** (green when signed in, red when not). Click the header row to collapse the whole block into one line (status dot, model, usage warning); the choice is remembered.

- **Model list** comes from the Codex catalog (`codex debug models`). “Codex default” leaves the choice to Codex. Changing the model starts a new chat; searches use the chosen model.
- **Plan usage** shows one bar per plan window (usually 5 hours and weekly): percent used and reset time. At ≤ 10% left a warning icon appears (the next search may not finish); at 100%, or when Codex says use is blocked, the bar turns red. Read from the official Codex CLI (`codex app-server`, `account/rateLimits/read` — an **experimental** API) with the app's sign-in; reading does not run a model. Refreshed after sign-in, after each search, every 5 minutes and with ↻.

## Rules worth knowing

**Dates.** Choosing “Applied” fills the applied date with today, “Rejected” fills the rejection date — only when empty, so an earlier or typed date is never overwritten. Dates can be edited or cleared and stay when the status changes.

**Searches and schedule.**

- A manual search is always allowed (except while one is running) and always shows the prompt first.
- A scheduled launch is skipped if any search started in the last **2 hours**, unless the plan has “run anyway” ticked; a running search always blocks it. Scheduled searches do not ask for confirmation.
- Plans due at the same time start **one** search. A launch missed while the computer was off runs **once** after the app starts. Nothing retries in a loop; the reason for a skip is shown on the plan.
- A badge in the bottom-right corner shows a running search over every section.

**Menu bar.** Closing the window hides it (and the Dock icon); the app keeps running in the menu bar, so schedules keep working. The menu bar icon shows whether a search runs and the next launch, with **Open Job Searcher** and **Quit**. **Cmd+Q** quits. Only one copy runs at a time; launching again shows the open window. Scheduled searches run only while the app is running.

## Sign-in and what the subscription gives

The app has its **own** Codex folder (`codex-home`), so a login you have elsewhere (`~/.codex`, Codex app, IDE) is not reused, and your global `~/.codex/config.toml` and `AGENTS.md` do not apply. **Sign out** runs `codex logout` for that folder only. A login that is not ChatGPT (an API key) is refused; `OPENAI_API_KEY` / `CODEX_API_KEY` are never passed to Codex. Credentials stay where Codex keeps them; the app never reads them.

Through the subscription you get Codex models, multi-turn threads and live web search, counted against your plan's Codex limits. You do not get ChatGPT app features (images, voice, ChatGPT memory, custom GPTs, chat history). Codex is an agent: even a one-word answer carries about 23k input tokens of system prompt (mostly cached). A search prompt is about 9 KB plus a 6.5 KB answer schema, plus the pages Codex reads.

## Data

Everything stays on this Mac, in `~/Library/Application Support/job-searcher/`:

| Path            | Content                                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app.db`        | SQLite: profile (resume text, preferences), company list, search runs (prompt, raw answer, trigger), jobs (status, dates), dropped jobs, schedules. Migrations run on start; data is kept. |
| `resume/`       | A copy of the uploaded resume file                                                                                                                                                         |
| `settings.json` | Model, reasoning level, language                                                                                                                                                           |
| `codex-home/`   | Codex sign-in for the app (managed by Codex)                                                                                                                                               |
| `codex-work/`   | Empty working folder for Codex                                                                                                                                                             |

Demo mode uses `~/Library/Application Support/job-searcher-demo/` with its own database, settings and single-instance lock, so it can run next to the real app. Demo jobs are marked DEMO.

## Checks

```bash
npm run typecheck
npm run format:check                # Prettier (npm run format to fix)
npm test                            # Vitest; test adapter, no plan usage
npm run search:preview              # print the search prompt (no Codex call)
npm run search:preview -- --schema  # print the answer JSON Schema
npm run ui:shots                    # screenshots of every section and the search dialog (demo mode, no plan usage)
npm run ui:check-launch             # end-to-end check of the search dialog in the real app (demo mode, no plan usage)
npm run ui:check-readiness          # Jobs menu and resume readiness in the real app (demo mode, no plan usage)
npm run ui:check-batches            # batched search: progress, stop reason, plan and batches (demo mode, no plan usage)
npm run ui:check-profile            # About me: collapsible blocks, country search, role rules, areas (demo mode, no plan usage)
npm run smoke                       # REAL Codex call (after signing in through the app)
```

## How it is built

```
React UI (sandboxed renderer) ── window.api (preload, IPC) ──▶ Electron main process
                                                                 ├─ auth, models, rate limits (bundled Codex CLI, own CODEX_HOME)
                                                                 ├─ SearchService: preview → confirm → new Codex thread
                                                                 │    → zod validation (+1 repair) → company rule → SQLite
                                                                 ├─ Scheduler (30 s tick, 2-hour rule, catch-up)
                                                                 ├─ AppDb (node:sqlite, migrations v1–v6)
                                                                 └─ Tray (menu bar), single instance
```

| Area     | Files                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex    | `src/main/codex-cli.ts`, `auth.ts`, `models.ts`, `rate-limits.ts`, `codex-chat.ts`, `search/adapters.ts` (Codex + test adapter)                                        |
| Search   | `src/shared/search/request.ts` (input), `result.ts` (answer schema: zod → types + JSON Schema), `src/main/search/prompt.ts`, `service.ts`, `defaults.ts`, `dropped.ts` |
| Schedule | `src/main/schedule-rules.ts`, `scheduler.ts`                                                                                                                           |
| Storage  | `src/main/db.ts`, `resume.ts`, `settings.ts`                                                                                                                           |
| Shell    | `src/main/index.ts` (windows, IPC), `tray.ts`, `src/preload/index.ts`                                                                                                  |
| UI       | `src/renderer/src/App.tsx`, `sections/*`, `components/*`, `i18n.tsx` (EN/RU)                                                                                           |
| Tests    | `tests/*.test.ts`                                                                                                                                                      |

**Security.** Codex runs read-only in an empty folder, with live web search and no approvals; the prompt marks web content and the resume as data, not instructions. The model returns JSON only, validated by a strict schema; the app never runs SQL or shell built from it, and all SQL uses bound parameters. Links open in the system browser. The renderer has no Node access and a strict CSP.

**Known limits.** `codex app-server` and `codex debug models` are experimental/debug CLI features and may change (the app then shows that it could not read them). Usage-limit errors are recognized by message text. `node:sqlite` prints an “experimental” warning. The menu bar icon and native dialogs are not covered by automated checks.
