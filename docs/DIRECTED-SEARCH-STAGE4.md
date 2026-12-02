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
