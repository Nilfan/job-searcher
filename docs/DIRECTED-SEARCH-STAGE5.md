# Directed search — Stage 5: search parameters, direction and confirmation

Date: 2026-12-03. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 5. It also covers what Stage 4 left for it: interest areas in the search, and the "Use interest areas" switch.

## 1. What the user gets

**Start search** on the Search page no longer shows a long prompt to accept. It opens a large dialog, **Search parameters / Параметры поиска**.

- **What it holds:** everything the search will use, filled from the saved settings.
- **Layout:** collapsible blocks. Each block has a one-line summary and a **changed for this run: n** badge. Once a block differs from the saved settings, it also gets **Reset to saved** and, where it applies, **Save to my settings**.
- **Scrolling:** the dialog scrolls inside. The footer stays visible and holds:
  - the list of differences from the settings;
  - **Reset all**, **Cancel** and **Check parameters**.

### The blocks

| Block                        | What the user can do                                                                                                                                                                                                                                                                                                                                                                   | Saving to settings                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Limit and model              | **Job limit** (1–20, default 5); model and reasoning level from the available list; language of the results.                                                                                                                                                                                                                                                                           | — (the model is still chosen in Settings)                                                                           |
| Direction                    | **Automatic**, **Choose directions** or **My own direction**. See section 2.                                                                                                                                                                                                                                                                                                           | — (never written into preferences)                                                                                  |
| Resume                       | Shows the source (file or typed) and whether the text was edited. The resume can be left out of the run, or its text edited. The uploaded file is never changed.                                                                                                                                                                                                                       | The edited text replaces the saved text. Leaving the resume out is for one run only.                                |
| Geography, salary and wishes | Shared country picker, minimum salary, currency and wishes. An empty value shows "not set".                                                                                                                                                                                                                                                                                            | Yes                                                                                                                 |
| Rules                        | The About me rules form: every hard rule (including the company exclusion countries) and every soft wish.                                                                                                                                                                                                                                                                              | Yes                                                                                                                 |
| Company blacklist            | Every "Rejected me" / "Excluded" company. Untick to lift its ban for this run only. Add a company to exclude for this run only. A search field appears when there are more than 8. All other companies are listed collapsed: they are sent as known.                                                                                                                                   | No. Company statuses are changed in Companies, and history is never touched.                                        |
| Company / job preferences    | Each block has its own "use in this run" switch. Each entry can be switched on or off, its text and direction edited, and new run-only entries added (the 10-entry limit applies). Generated cards show the model's basis and, after an edit, the original text and **edited for this run**. If no profile is built, or it is out of date, the block says so and links to Preferences. | On/off, own texts and new entries are saved. Generated texts are model output and stay run-only (the user is told). |
| Interest areas               | The "use in this run" switch; switch areas on or off, rename them, describe them, add run-only areas.                                                                                                                                                                                                                                                                                  | Yes: changes, on/off and new areas (saved as Custom)                                                                |
| Stored roles and history     | Whether to send the stored roles, and the recent directions, with the lists shown.                                                                                                                                                                                                                                                                                                     | — (facts are never edited)                                                                                          |

### Checking and starting

**Check parameters** validates the draft into one snapshot and shows a **Brief** built from it:

- **What:** the direction, or "chosen automatically".
- **Where:** countries, preferred roles and salary.
- **Limit.**
- **Rules,** and the blacklist size.
- **Sources:** which are on or off, with counts.
- **Lifted for this run:** every lifted ban and every removed rule, one by one.
- **Warnings:**
  - the direction conflicts with a rule;
  - a preference profile is out of date;
  - the saved settings changed while the dialog was open.

**Show the full prompt** opens the exact prompt. Reading it is optional.

**After checking:**

- The button becomes **Start search**, and it sends exactly that snapshot.
- Any edit drops the checked state. The draft has to be checked again before it can start.

**Closing the dialog:**

- Cancel, Escape or the backdrop never start a search and never save anything.
- With unsaved edits, the dialog asks before discarding them.

**The last-run summary** on the Search page shows:

- the limit and direction mode of the run;
- a collapsible "Differs from your settings (n)" list.

**Cold start (plan 4.5).** With **Automatic** direction and no preference or area switched on, **Check parameters** is disabled. The dialog then offers:

- suggest areas (opens About me);
- add an area by hand;
- set a direction for this run.

Leaving for About me or Preferences keeps the draft. On return, its areas and preference blocks are refreshed from the settings. See `docs/DIRECTED-SEARCH-STAGE4.md`, section 8.

## 2. Direction (5.4)

- **Automatic:** no extra call. The prompt asks the model to pick one to three directions from the switched-on parts of the draft, and to name them at the start of `notes`.
- **Choose directions:** **Suggest directions** makes one ChatGPT request, with web search off, built from the **draft**. The dialog says it uses plan usage and searches no jobs.

  The answer has a strict schema: up to 5 options, each with a title, products and tasks, roles, a basis, and possible conflicts. The app adds its own check of the options against the hard rules.

  The user ticks one or more options; only the ticked ones are sent.

  Options carry a key of the inputs they were made from (`directionInputs`). After the resume, wishes, countries, rules, enabled preferences, areas or history change, the options are marked as needing a check.

- **My own direction:** free text for this run, never written into the preferences.
- **Conflicts:**
  - **Where they come from:** an excluded domain, role type or seniority named in the direction or an option, as found by a word check, plus what the model reports for its options.
  - **How they are shown:** as a warning with an **Edit rules** link that opens the rules block.
  - **What is never done:** relaxing a rule on its own.

  **Recent directions** (the latest 5) can be sent, so the model tries something different.

## 3. One snapshot (5.5) and run-only edits (5.3)

**Shared contract.** `src/shared/search/launch.ts` holds:

- the snapshot type `LaunchParams`;
- `launchChanges(saved, draft)`: the list of differences, with every removed rule and lifted ban as its own entry;
- `runBlacklist`, `usedPreferences` and `usedAreas`;
- `directionInputs`, `directionText` and `directionConflicts`.

**Main process.** `src/main/search/launch.ts`:

- `savedLaunchParams(db, defaults)` reads only the user's saved data. No old defaults are filled in.
- `normalizeLaunchParams(draft, saved, forRun)` cleans and limits every field like the saved settings do. It refuses a draft that cannot run:
  - `badMaxJobs`;
  - `needCountry`;
  - `needResumeOrWishes`;
  - `resumeEmpty`;
  - `directionEmpty`;
  - `directionNotPicked`.

  Stored roles and history always come from the database: the draft can only switch them on or off.

- `launchRequest(params)` builds the prompt input. A lifted ban is sent as `known`, and a run-only exclusion as `excluded`. A changed generated text is sent with origin `user`, never as model output.
- `saveLaunchBlock(db, block, params)` is **Save to my settings**, through the usual AppDb methods, so revisions and "out of date" marks follow the existing rules.

**`SearchService`:**

- **`preview(draft, fingerprint)`** validates the draft into a snapshot and builds the prompt from it. It keeps the snapshot, the prompt and the change list together. It reports `savedChanged` when the saved settings changed after the dialog opened; the draft is not replaced by them.
- **A confirmed preview stays valid** when saved settings change meanwhile. It is refused only:
  - after 30 minutes;
  - after another run, because the list of stored roles is then incomplete.
- **`run`:**
  - uses the snapshot for the model and effort of the session and for the run record;
  - applies the snapshot's blacklist and company-country rule after the answer, not the saved list;
  - still checks duplicates against the whole database, whether or not stored roles were sent;
  - for a scheduled run, uses the saved settings, so dialog edits never reach schedules.

**Run record.** Each run writes one `search_directions` row. Stage 1 created this table; this stage is the first to fill it. The row holds:

- the mode and the profile switches;
- the profile ids;
- the areas;
- the direction text;
- in `brief_json`: the limit, model, effort, language, the list of changes, the blacklist, and source counts.

The exact prompt stays on the run. `RunSummary.launch` exposes the row. No migration was needed.

**Prompt additions** (`buildSearchPrompt`):

- company and job preferences (only switched-on entries, marked user or model, "never a reason to reject on its own");
- interest areas;
- the direction (or the "automatic" instruction);
- recent directions;
- the job limit as a stop condition ("stop once you have found and verified N … never relax a rule or pad the list").

**New AI kind:** `directions`. It takes the one-request gate and shows in the running-request chip.

**Removed:** `features/start-search`, the old two-step button. It is replaced by `widgets/launch-search`.

## 4. Verification

**`tests/launch.test.ts`, 12 tests:**

- **Saved parameters:** only saved data, limit 5; preferences, areas and the automatic direction reach the prompt.
- **A full draft:**
  - resume, countries, salary, a removed hard rule, a new soft wish, a preference switched off, a generated text edited (sent as `user`), a run-only preference, a custom direction, a limit of 2, and model and effort are all used by the prompt and the session;
  - the change list names each edit;
  - the run records the snapshot;
  - nothing is saved;
  - the next run's history shows the direction.
- **Blacklist:**
  - a ban lifted for one run lets the job through, and the next run drops it again; the company status is unchanged;
  - a run-only exclusion is dropped by the app.
- **Stored roles:** stored roles left out of the prompt are still caught as duplicates.
- **Validation errors:** each one listed in section 3.
- **Without the resume:** the search runs on the wishes alone.
- **A scheduled run:** ignores a dialog draft.
- **Save to my settings:** writes only the chosen block; generated texts are never rewritten; areas are added and switched off.
- **Choose directions:** offline, from the draft and not the saved settings; at most 5 options; the app's conflict check; picked options in the prompt; outdated after an input change; switched-off sources left out of its prompt.

**Changed tests.** Two existing tests expected a preview to expire when the saved settings changed. They now check the Stage 5 rule: the confirmed snapshot is kept, and the next preview sees the change.

**Checks.** `npm test` (352 passed), `typecheck`, `format:check` and `build` pass.

**Not checked:** real Codex calls for the search or the directions. The dialog itself is checked in the real app by `npm run ui:check-launch`.

## 5. Open points (resolved 2026-12-03)

- **The fixed soft preference** "Prefer roles with a real user-facing product scenario…" was removed from `candidateSections`. Plan 5.6 asks for no hidden conditions. A test checks that the prompt holds no such line. Anyone who wants it back can add it as a job preference or a wish.
- **Salary.** Only a minimum and a currency exist in the saved schema, so the form offers only those. It has no range, period or compensation type.
- **Saving a block is not atomic.** A block save runs one AppDb call per entry. If one fails (for example, the 10-preference limit), the earlier entries stay saved, and the error is shown.
- **Job limit (resolved).** The prompt asks the model to stop after N jobs. The app also enforces the limit on its own:
  - after its checks, it accepts at most N new matching jobs;
  - a job found again is updated but does not count;
  - further new jobs go to Dropped jobs with the reason "beyond the job limit of the run" (`over_limit`), kept in full so they can be added back;
  - interrupting the research itself at step N is Stage 6 (staged execution).
- **A saved resume** is now required to search (plan 4.7). The service checks it too.
- **Visual checks:** the dialog is now checked in the real app with `npm run ui:check-launch` (see the Stage 4 doc, section 9).
