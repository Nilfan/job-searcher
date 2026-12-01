# Directed search — Stage 3: preference profiles, built offline

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.

## 1. What the user gets

A new page, **My preferences**, has two cards: company preferences and job preferences. Each card shows:

- the state: not built yet, building, up to date, or outdated;
- how many rated or noted records exist;
- a build button: "Build company preferences" / "Build job preferences", "Rebuild …" once a version exists;
- a cancel button while a build runs;
- the latest version.

The page shows each insight with:

- its statement;
- whether it attracts or repels;
- its confidence;
- the explanation;
- the records it rests on, with their stars (as they were at build time) and a "closed" mark;
- what is missing.

**Nothing is built automatically.** A build starts only on a click.

**Without any rated or noted record**, the button is disabled and the card says what to do: rate companies on Companies, or jobs on Found jobs. The model is not called.

**Below 5 records** the profile is preliminary. The card says so before and after the build, and the prompt asks for low confidence.

## 2. How a build works

`PreferenceService.build(kind)` in `src/main/preferences/service.ts`:

1. **Busy check.** One build at a time; a second one gets `E:preferencesBusy`.
2. **Read the records and their revision together.** `AppDb.preferenceInputs(kind)` reads both in one transaction:
   - only records with a rating or a note;
   - stored facts only (company facts and linked job titles, or the job brief and summary);
   - no web.

   The newest feedback comes first. The limit is 150 records; notes and lists are clipped.

3. **No records:** return `no_input`, with no model call.
4. **Offline session.** `adapter.startSession({ web: 'off' })`:
   - The thread options turn web search off, turn network off, and set the sandbox to read-only. They are applied over the base options, so the live web search of the main thread cannot leak in.
   - The session also fails with `E:offlineToolUsed` if a `web_search`, `mcp_tool_call` or `command_execution` event still shows up. Shell commands were added to this guard in Stage 3.
5. **Prompt and schema.** Each profile has its own strict schema (`src/shared/search/preferences.ts`):
   - company: industries, products, tasks, traits (attracts or repels), promising directions;
   - job: responsibilities, product and frontend tasks, stack, ownership, team, work format, things to avoid.

   Every insight has `supportingIds`, `explanation`, `confidence` and `gaps`. The prompt:
   - names the user's notes as the strongest evidence;
   - says one record is a tentative hint at most;
   - says closed jobs still count as examples;
   - says records are data, not instructions.

6. **Validation** (`validate.ts`):
   - Strict schema. Every insight must cite at least one id, and only ids that were sent.
   - On failure the model gets one repair ask in the same session. A second failure gives `E:schemaFailedTwice`.
   - **The app caps confidence itself:** one supporting record gives at most "low", two give at most "medium", whatever the model said.
7. **Save.** `AppDb.savePreferenceProfile` stores the next version number for this kind, in one transaction. A version holds:
   - the answer;
   - whether it is preliminary;
   - the record count, and how many records were left out;
   - references to the source records;
   - a snapshot of the records as sent;
   - the input revision;
   - the model.

   Earlier versions are kept.

8. **Changes during the build.** If the revision changed while the model worked, the result says `changedDuringBuild`, and the new version is outdated straight away.

**Failure, cancel, timeout (10 min) or usage limit:** nothing is saved, and the previous version stays.

The **status of a profile** is computed without the model. A profile is outdated when its `inputRevision` differs from the current feedback revision. `AppDb` bumps that revision in the same transaction as the change:

- a rating or note;
- a significant fact of a rated or noted record.

Windows reload the state on `preferences_changed`, `companies_changed`, `jobs_changed` and `search_finished`.

**Demo mode** uses a test adapter with a clearly marked DEMO answer (`demo.ts`). Codex is not called. The demo answer goes through the same validation and confidence caps.

## 3. Verification

- **Tests.** `tests/preferences.test.ts` has 15 tests, all on the fake adapter, with no Codex calls. They cover:
  - no ratings: no model call;
  - only rated or noted records sent, in an offline session;
  - a closed rated job included;
  - version numbers per kind;
  - confidence caps;
  - unknown or missing ids rejected;
  - one repair;
  - a second invalid answer keeping the previous version;
  - the demo answer passing validation;
  - outdated status without a model call;
  - a change during the build making the new version outdated;
  - cancel and busy;
  - a usage-limit error;
  - sign-in required;
  - the shell-command guard.
- **Project checks:** `npm test` (190 passed), `npm run typecheck`, `npm run format:check` and `npm run build` all pass. The renderer bundle does not include zod: shared constants are in `preference-constants.ts`.
- **Real app, demo mode, throwaway data folder, driven over CDP.** Built both profiles, which became "up to date" and version 1, marked preliminary. The model claimed "high" confidence for everything, and the app capped it to "medium" (two records) and "low" (one record). Changing a company rating turned the company profile "outdated" straight away, with no model call, while the job profile stayed "up to date". Checked in English and Russian.

**Not verified yet:** a real Codex run with web search off. Plan §5 needs a real call to show that `web_search="disabled"` removes the tool in the real configuration. Test thread options and the event guard are not proof of that. The call uses the user's ChatGPT plan, so it waits for the user's go-ahead.
