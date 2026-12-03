# Directed search — Stage 4 (part 1): interest areas by hand

Date: 2026-12-02. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 4. Covers 4.1 and the manual part of 4.3. Model suggestions (4.2), picking suggestions (rest of 4.3), use in the search (4.4) and the cold start (4.5) come later.

## 1. What the user gets

On **About me**, a new card **Interest areas / Интересующие области**, after the search rules:

- **What it is for.** A short explanation: industries or product areas to explore. They help decide where to look for companies and jobs. They are not a ban on other areas, and they need no ratings.
- **Add my own area.** The form has:
  - a name (required);
  - a description (optional);
  - examples of products and tasks (optional; one per line or comma-separated).

  No model call. The area is saved switched on. Save is disabled while the name is empty, and the app refuses an empty name too.

- **Each area shows:**
  - an on/off checkbox;
  - the name;
  - the oval **Custom / Своё** tag;
  - Edit and two-step Delete;
  - the description and examples.

  Switched-off areas stay visible, dimmed, as preferences are.

- **Counter** in the title, e.g. `1 of 2 on`. Only switched-on areas will reach the search.
- **States:** loading, empty ("No areas yet…"), load error, and save errors under the form. All in EN/RU.
- **Duplicates** are refused: "This area is already in your list (switched-off areas included)". Case, punctuation and spacing are ignored, so `Developer tools` and `developer-TOOLS` are the same area. Different wording (`dev-tools`) is not caught here. Catching meaning-level repeats belongs to generation (4.2).
- **No list limit.** The Stage 3.7 limit of ten preferences does not apply to areas.

**Generated areas are ready in storage and in the UI, but the app cannot create them yet.** A generated area shows:

- the **Generated / Сгенерировано** tag;
- a collapsed **Why it was suggested** section with the model's basis and a note: "a guess about your interest, not market research or proof of hiring";
- after the user edits it, an **Edited** tag and the original suggestion.

The "Suggest areas from my experience" button is not shown yet. It arrives with 4.2, so no button is there that does nothing.

## 2. How it works

**Storage.** Migration `20261202193607_interest_areas` extends the Stage 1 `industries` table, which was never used until now. Only `ADD COLUMN`, nothing rewritten.

| Column                     | Meaning                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `name`, `normalized_name`  | Name as written, and `interestAreaKey(name)`. The key stays unique.                                     |
| `origin`                   | `user` = Custom, `model` = Generated.                                                                   |
| `explanation`              | Generated: the model's basis. Never changed by an edit. Empty for Custom.                               |
| `description` (new)        | The user's description.                                                                                 |
| `examples_json`            | Examples of products and tasks.                                                                         |
| `selected`                 | Active (on/off). The column keeps its Stage 1 name; in code it is `active`.                             |
| `suggestion_json` (new)    | Generated: the suggestion exactly as returned (name, basis, examples).                                  |
| `edited_at` (new)          | When the user last changed name, description or examples. An edit that changes nothing does not set it. |
| `created_at`, `updated_at` | Dates.                                                                                                  |

**Contract.** `src/shared/search/interest-areas.ts` holds:

- the types `InterestArea`, `InterestAreaInput` and `InterestAreaSuggestion`;
- the limits: name 120, description 500, up to 10 examples of 120 characters each;
- `interestAreaKey`;
- `parseAreaExamples`;
- `activeInterestAreas`, the filter that Stages 5–6 will use.

**AppDb.** The methods are `listInterestAreas`, `addInterestArea(input, suggestion?)`, `updateInterestArea`, `setInterestAreaActive` and `deleteInterestArea`. Input is trimmed, empty examples and repeated ones are dropped, and limits are checked. The new errors are `interestAreaEmpty`, `interestAreaTooLong` and `interestAreaExists`. An unknown id gives `notFound`.

**IPC:**

- `interestAreas:list`, `add(input)`, `update(id, input)`, `setActive(id, active)`, `remove(id)`;
- each change returns the new list and sends `interest_areas_changed` to every window;
- a clean-up of preferences or of all data sends that event too.

**Clean-up.** Areas are cleared with the **preferences** part, as the `industries` table already was (Stage 3.9). The button and dialog now say "interest areas" instead of "industries".

**Renderer (FSD):**

- `entities/interest-area`: the store, the form and the list;
- `features/add-interest-area`: the add button;
- `widgets/interest-areas`: the card on About me.

The two-step delete moved to `shared/ui/InlineDeleteButton`. Preferences use it too, and nothing changed in how it behaves.

## 3. Verification

- **Tests:** `tests/interest-areas.test.ts` has 9 tests. They cover:
  - an empty start;
  - adding a Custom area with no ratings and no model call;
  - trimming and dropping repeated examples;
  - empty, too long and duplicate input refused, switched-off areas included;
  - edit, on/off and delete, and unknown ids refused;
  - an edit that changes nothing does not mark the area edited;
  - a generated area keeps its suggestion and basis after an edit;
  - records and their on/off state survive a restart;
  - areas are counted and cleared with the preferences part;
  - the key and examples helpers.
- The Drizzle schema test checks the new columns against the migrated database.
- The FSD boundary test covers the new slices.
- `npm test` (305 passed), `typecheck`, `format:check` and `build` pass.
- **Demo app** (separate data folder, Playwright over Electron). Checked:
  - the empty state;
  - adding an area with examples;
  - a duplicate refused with the message;
  - adding an area with a description;
  - switching one off (dimmed, counter `1 of 2 on`);
  - after a restart, both areas and their state are still there.

  Generated areas were not checked in the running app, because nothing can create them yet. Tests cover them.

## 4. Not done here

- **4.2:** the "Suggest areas from my experience" button, the prompt (no web), the strict schema of up to five cards, and the "not enough data" state.
- **4.3:** suggestions shown with unticked checkboxes; on a rerun, extra suggestions only, with no duplicates or meaning-level repeats, and switched-off areas not switched back on. `addInterestArea(input, suggestion)` is ready to save a picked suggestion.
- **4.4–4.5:** passing switched-on areas to Stages 5–6, with a snapshot per run; the "Use interest areas" switch; the cold-start paths.
- **Not checked:** the compact view and keyboard use beyond the form basics (Escape cancels, Enter saves, the checkbox and buttons are focusable).

---

# Stage 4 (part 2): suggestions from the model

Date: 2026-12-03. Covers 4.2, the rest of 4.1 and 4.3, and the checks of 4.6 that do not need Stage 5.

## 5. What the user gets

The **Interest areas** card has a second button, **Suggest areas from my experience / Предложить области по моему опыту**, under **Add my own area**.

- **What it reads:** the **saved** resume, wishes, preferred roles and interesting domains. Unsaved edits on About me are not read.
- **When it is disabled:** when all four are empty. The hint then says what to add, and that adding by hand always works.
- **Web search:** off.
- **While it runs:** the button says **Suggesting…** and offers **Cancel**. The running-request chip shows "Suggesting interest areas"; a click on it opens About me. Other ChatGPT buttons are disabled meanwhile, as for every request.

**Suggestions** appear in a dashed box, **Suggestions (n)**, at most five per answer. Every checkbox starts **unticked**. Each card shows:

- the name, with the **Generated** tag;
- the basis: the concrete experience or wish it rests on;
- **From your profile: “…”**, the words from the profile that the basis quotes;
- examples of products and tasks.

Below the cards:

- the hypothesis note: "a guess about your interest, not market research or proof of hiring";
- **What would help:** when the model named something missing from the profile.

**Actions:**

- **Add ticked (n)** saves only the ticked suggestions. They are saved as Generated areas, switched on, with the original suggestion kept, so "Why it was suggested", "Edited" and "Original suggestion" from part 1 work for them. The unticked suggestions stay in the box.
- **Dismiss suggestions** drops the box. Saved areas are untouched.

**Outcomes:**

- **Nothing could be grounded:** "Your profile does not say enough…", plus the model's list of what to add. Nothing is invented.
- **Every suggestion repeated a saved area:** the user is told so.
- **Some suggestions repeated saved areas:** they are left out, and the message counts them.
- **Error or cancel:** the translated error, plus "Your saved areas are unchanged". The earlier waiting suggestions stay too.

**Asking again** gives a new box. It replaces the unticked suggestions from before.

- Saved areas are sent to the model as "do not suggest again, not even reworded".
- The app also drops any suggestion whose name matches a saved area. Case, punctuation and spacing are ignored, and switched-off areas count.
- Saved areas are never changed, switched back on or duplicated. Switched-off, edited and Custom areas stay exactly as they are.

**Limits:** "Up to five" is per answer. The saved list has no limit, as before.

## 6. How it works

| Piece                                 | What it does                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/interest-areas/prompt.ts`   | Offline prompt. Profile blocks: `RESUME`, `WISHES`, `PREFERRED_ROLES`, `INTERESTING_DOMAINS`. Also `EXCLUDED_DOMAINS` (hard rule: never suggest) and `SAVED_AREAS` (do not repeat). Examples in the text are marked as illustrations, not a list to pick from. |
| `src/main/interest-areas/validate.ts` | Strict zod schema `{ suggestions: [{ name, basis, quote, examples(1–5) }] ≤ 5, missing ≤ 5 }`, no extra fields. Every `quote` must occur in the sent profile (case and punctuation ignored). Names must not repeat within the answer.                          |
| `src/main/interest-areas/service.ts`  | `InterestAreaService`: `suggest`, `cancel`, `state`, `pick(at, indexes)`, `dismiss`. Session `{ web: 'off' }`, one repair at most, 5-minute timeout, claims the app-wide AI gate as `interest_areas`.                                                          |
| `src/main/interest-areas/demo.ts`     | Demo answer for `npm run dev:demo`. Quotes the profile so the checks pass, and marks every text "DEMO".                                                                                                                                                        |

**When the model is not asked.** An empty profile returns `no_input`.

**The quote check.** A basis whose quote is not in the profile gets one repair request. If the repair fails too, the result is `E:schemaFailedTwice`.

**Where suggestions live.** Waiting suggestions are held in the main process, not in the database, so every window shows the same box.

**How picking works.** `pick` takes the `at` timestamp of the list the user saw. A list that was replaced or dismissed is refused with `E:areaSuggestionGone`. A name saved in the meantime is skipped and counted.

**Clearing data.** Clearing the **preferences** part or **all data** drops the waiting suggestions. Both parts are also blocked while a suggestion request runs (`BLOCKED_BY`).

**IPC:**

- `interestAreas:suggestState`;
- `interestAreas:suggest`;
- `interestAreas:cancelSuggest`;
- `interestAreas:pickSuggestions(at, indexes)`;
- `interestAreas:dismissSuggestions`.

Changes are announced with `interest_areas_changed`.

**Contract.** `src/shared/search/interest-areas.ts` gains:

- the types `InterestAreaSuggestState` and `InterestAreaSuggestResult`;
- the limits `MAX_AREA_SUGGESTIONS = 5`, `MAX_SUGGESTION_EXAMPLES = 5` and the basis and quote lengths;
- an optional `quote` on `InterestAreaSuggestion`, stored inside `suggestion_json`. No migration was needed.

**Renderer.** The suggestion store lives in `entities/interest-area`. The new slice `features/suggest-interest-areas` holds the button and the box. The card widget shows the box under **Add my own area**.

## 7. Verification (part 2)

**Tests.** `tests/interest-area-suggest.test.ts` has 13 tests. They cover:

- **When the model is asked:** never with an empty profile; otherwise in an offline session, with the profile, the excluded domains and the saved areas in the prompt.
- **The schema:** at most five suggestions, no extra fields.
- **The quote check:** a made-up quote gets one repair and then fails; a repaired answer is accepted.
- **Repeats:** suggestions that repeat saved or switched-off areas are dropped and counted, and the switched-off area stays off.
- **An empty answer:** gives `insufficient` with the model's hints.
- **Error and cancel:** saved areas and the waiting list are kept.
- **The AI gate:** a suggestion request claims it, and is refused while another request runs.
- **Picking:** only ticked suggestions are saved, as Generated and switched on; the unticked ones keep waiting.
- **Stale or dismissed lists:** a stale list is refused, a name saved in the meantime is skipped, and dismissing clears the box.
- **A rerun:** keeps a switched-off, edited area as it is and offers only new names.
- **The demo answer:** passes the app's checks.

**Checks.** `npm test` (340 passed), `typecheck`, `format:check` and `build` pass.

**Not checked:**

- the running app, because Playwright is not installed in this checkout;
- the compact view and keyboard use of the suggestion box. Its checkboxes and buttons are native controls with labels.
- a real Codex call (no plan usage was spent).

## 8. 4.4 and 4.5, done with Stage 5

**4.4: areas in the search.** The **Search parameters** dialog (see `docs/DIRECTED-SEARCH-STAGE5.md`) has an **Interest areas** block with a "Use interest areas in this run" switch.

- Only switched-on areas of the draft go into the prompt, under "Interest areas (where to explore; not a ban on other areas)".
- The run records them in its snapshot.
- Areas can be added, renamed or switched off for one run, or saved to the settings.

**Areas vs hard rules:** each switched-on area (name, description, examples) gets the same word check as the direction. A hit shows a warning under the area and in the brief. The rule keeps priority and is never changed on its own.

**4.5: cold start.** The dialog will not check or start a search when all three hold:

- the direction is **Automatic**;
- no preference of either profile is switched on;
- no interest area is switched on.

Instead it shows three ways out:

- **Suggest areas from my resume** opens About me and keeps the draft.
- **Add an area by hand** opens the areas block, where a run-only area can be added.
- **Set a direction for this run** switches to **My own direction**.

When the user comes back, the draft is restored. Its areas and preference blocks are taken fresh from the settings, so new areas show up.

**Not required:**

- No area generation is forced when an own direction or a preference is switched on.
- No area is switched on silently.

**Limit:** the check lives in the dialog only. A preview called directly through IPC, and scheduled runs (Stage 9), are not blocked by it.

## 9. Plan 4.7 (2026-12-03)

**Interest area rows in the search dialog.** The on/off checkbox, a one-line name field and the Generated/Custom tag sit on one row. The field takes the room between them (`min-width: 0`): a long name scrolls inside it and never wraps the row or the page.

**The closed Direction block** shows the actual choice, not only the mode:

- **Automatic** / **Автоматический выбор**;
- **My Own Direction (Custom)** / **Своё направление (Custom)** with the start of the text;
- for **Choose directions**: each picked title on its own line, or **No directions chosen** / **Направления не выбраны**.

**Company blacklist of the run:**

- **What it lists:** every company the app knows, with its status (Known, Applied, Interview, Rejected me, Excluded). Statuses from before 3.10 were already migrated to these five.
- **Default:** a new dialog draft ticks all of them. The block says: "Ticked companies will not take part in this search. Untick a company to allow searching its jobs."
- **Tools:** "Excluded: n of m", plus **Tick all** and **Untick all**, which act on the whole list. A name search appears for more than 8 companies; it only hides rows and never changes their marks.
- **Layout:** left-aligned, checkbox before the name, status right after it. Columns read top to bottom and become one column in a narrow window.
- **What the marks do:** they are run-only. Company statuses, ratings, notes and application history never change.
- **Model:** `LaunchCompany.excluded`, one mark per company. `LaunchState` gained `initial`, the dialog's starting draft (`initialDraft`):
  - the saved settings, and so scheduled runs, still exclude only Rejected me / Excluded;
  - block badges, Reset and the discard question compare with `initial`;
  - the brief, the footer and the run record compare with the saved settings: lifted bans one by one, newly excluded companies as one counted entry;
  - a company created by the search itself is not in the snapshot, so it is not excluded.

**The Jobs menu item** is disabled, titled "No jobs yet", while the database has neither found nor dropped jobs. Table filters do not count. This replaces "Jobs is always available" from 3.9 and 7.4.

- Links to Jobs → Preferences (for example from the search dialog) still work.
- An open Jobs page is not closed when the last job goes.

**Search without a resume.** With no saved resume text (empty or only spaces), **Start search** is disabled.

- **Next to it:** the link **Please fill in your resume and other profile settings**. It opens About me at the resume card and focuses its text field, or its first button when there is no text yet.
- **What counts:** wishes alone are not enough; a resume typed in the app without a file is enough.
- **In the service:** `SearchService` checks the same thing (`E:needResume`) for previews and runs, so neither a direct IPC call nor an outdated window can skip it.
- **Excluding the resume:** leaving it out of one run in the dialog is still allowed. That run then needs wishes.

**Verification:**

- **Unit tests** in `tests/launch.test.ts`:
  - the starting draft versus the saved settings;
  - ticked companies are dropped and unticked ones pass;
  - statuses, notes and ratings are unchanged;
  - a company created during the run is not excluded;
  - switched-off and deleted areas are not in the prompt;
  - area conflicts.
- **Readiness tests:** `tests/db-service.test.ts` and `tests/prompt-preview.test.ts` cover the resume requirement and the typed resume.
- **`npm run ui:check-launch`:** 34 checks in the real app, in demo mode with a throwaway data folder and no plan usage. It covers:
  - no resume, with the link and focus;
  - Jobs disabled;
  - resume → suggested areas (unticked) → pick → dialog with no cold start;
  - every Direction summary;
  - all five statuses listed and ticked, left alignment, tick and untick all;
  - an area row with a long name on one line;
  - the brief and its counts;
  - Cancel leaving the database unchanged;
  - Russian in a 900×640 window, with no sideways scroll;
  - Escape.

  Screenshots go to `out/ui-check-launch/`.

**Additional readiness checks** (the "Дополнительная проверка" of 4.7): `npm run ui:check-readiness`, 18 checks in the real app.

- **Search:**
  - no resume, so the button is off and the link is shown, even with the seeded wishes;
  - a direct preview call is refused (`E:needResume`);
  - a resume of only spaces cannot be saved and leaves the button off;
  - a typed resume without a file turns it on;
  - clearing the resume turns it off again.
- **Jobs menu item:**
  - off with no jobs;
  - Jobs → Preferences opens from the search dialog's link while the item is off;
  - on after a search;
  - stays on when a filter hides every row;
  - on with only dropped jobs;
  - off without a restart when the last job goes, while the open page stays;
  - on with only found jobs.

Screenshots go to `out/ui-check-readiness/`.
