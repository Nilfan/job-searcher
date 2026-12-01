# Directed search — Stage 3.5: preferences as separate cards

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.5. Builds on `docs/DIRECTED-SEARCH-STAGE3.md`.

## 1. What the user gets

A built profile is now a list of **1–10 separate preference cards**, not one report split into sections. This applies to both profiles, company and job.

Each card shows its title and its direction:

- **suggest more**: suggest such records more often;
- **lower priority**: give them lower priority. This is never a ban. The card says that the blacklist and the hard rules do not change.

A card can also carry a **tentative** mark.

Opening a card shows:

- the conclusion in one sentence;
- a short explanation;
- the confidence and the kind of feature (industry, product area, stack, …);
- the rated records it rests on, with their stars and notes as they were at build time;
- rated records that point the other way;
- caveats.

The build date, the record count, and the up-to-date or outdated state stay visible. The version number is not shown (see section 6).

**No ratings:** 0 preferences. The model is not called (unchanged from Stage 3).

**Ratings without anything to explain them:** a record has **only a name** when it has no note and no stored facts:

- for a company: no website, product, industry, product type, tasks or stack;
- for a job: no brief and no summary. The title alone does not count.

When every rated record has only a name, the build button is disabled and the card explains what to do: add a note on why you rated it, or fill in basic information. The model is not called. When only some records are name-only, the hint says how many. The built profile then lists them as "not used as evidence".

**Old versions:** versions built in the Stage 3 format are kept and shown as before. A notice asks the user to rebuild for cards. No cards are made up from the old text.

## 2. How it works

- **Schema** (`src/shared/search/preferences.ts`): there is one strict answer per kind, `CompanyPreferenceCards` or `JobPreferenceCards`. Each holds:
  - `summary`;
  - `preferences`, at most 10;
  - `gaps`.

  A preference has these fields: `title`, `conclusion`, `direction` (`more` | `less`), `aspect`, `explanation`, `supportingIds`, `counterIds`, `confidence`, `tentative` and `caveats`. The `aspect` lists are kinds of features, not fixed categories, and they differ per kind.

- **Stored content** has `format: 2`. Content without `format` is read with the Stage 3 schemas. No migration is needed: the content is a JSON column.
- **Inputs:** `CompanyInput` and `JobInput` gain `onlyName`, and company inputs gain `website`. `AppDb` computes `onlyName` when it reads the inputs. The snapshot saved with each version keeps it, so the UI can name the records that were not used.
- **Service:**
  - all records are name-only → `{ status: 'insufficient' }`, with no session and nothing saved;
  - `PreferenceState` gains `onlyNameCount`.
- **Prompt:**
  - 1–10 separate conclusions; no padding and no duplicates;
  - look for features shared by several rated examples, and only features the stored facts or notes show;
  - observability is given only as an illustration of the format;
  - low ratings become soft "less" cards;
  - one low rating without a note gives a narrower or tentative conclusion;
  - name-only records are never evidence;
  - an empty list is the answer when nothing is supported;
  - contradicting records go into `counterIds` and `caveats`.
- **Validation** (`src/main/preferences/validate.ts`). These checks are done by the app, not left to the model:
  - every card cites at least one record that was sent;
  - a name-only record can never be cited;
  - a rating supports only its own direction, unless the record has a note. For "more" a company needs 3–4 stars and a job 4–5. For "less", 1–2 stars. A 3-star job is neutral.
  - counter-examples must be records that were sent, and must not also be supporting;
  - no two cards may have the same title (case and punctuation are ignored);
  - at most 10 cards.

  Failures get one repair request in the same session, as in Stage 3. After validation the app caps the confidence by the number of supporting records, as in Stage 3, and marks every single-record card tentative.

- **For later stages:** `searchSignals(content, records)` returns each card as a separate signal: title, conclusion, direction, tentative, confidence, and its basis with labels, stars and notes. The old format returns nothing. Stages 5–6 will use it: "more" raises priority and "less" lowers it, while hard rules are checked on their own.
- **Unchanged from Stage 3:** manual build only; an offline session with the event guard; atomic versions; a failure or cancel keeps the previous version; the outdated state; the change-during-build check.
- **Demo adapter:** returns one "more" card from highly rated records and one "less" card from low-rated ones. It never cites name-only records.

## 3. Verification

- **Tests:** `tests/preferences.test.ts` has 23 tests, all on the fake adapter. The new and changed ones cover:
  - unknown, missing and counter ids;
  - name-only records rejected as evidence;
  - rating and direction consistency, with a note as the exception;
  - duplicate titles and more than 10 cards rejected;
  - single-record cards becoming tentative with low confidence;
  - an empty list accepted;
  - the demo answer passing validation without citing name-only records;
  - the card format saved and turned into search signals, with a "less" card leaving the blacklist untouched;
  - all name-only → `insufficient`, no model call;
  - the prompt marking name-only records;
  - a Stage 3 version still readable, with no signals.
- **Project checks:** `npm test` (212 passed), `npm run typecheck`, `npm run format:check` and `npm run build` all pass. The renderer bundle still has no zod.
- **Real app, demo mode, throwaway data folder, driven over CDP:**
  - Three companies rated by name only: the button was disabled with the explanation, and `build` returned `insufficient` without a model call.
  - Notes added to two of them, then built: two cards ("suggest more" and "lower priority"), both tentative with low confidence. The details showed stars, notes, counter-examples and caveats. The third company was listed as not used.
  - Checked in English and Russian.

**Not verified:**

- A real Codex run. It is still pending from Stage 3, and it uses the user's ChatGPT plan, so it waits for the user's go-ahead. Whether the real model follows the prompt on card quality (merging similar features, narrow negative conclusions) can only be judged on real data.
- The job-profile cards were not clicked through in the UI: demo search needs a sign-in. They are covered by unit tests.

**Known gap until Stage 3.6:** the hints suggest "fill in basic information", but the action to do that arrives in Stage 3.6. Until then the only way is a note on the record.

## 4. Addition: clearing a profile

Each profile card has a **Clear company preferences** / **Clear job preferences** button. It is shown only once a version exists.

- **Confirmation:** a dialog says that the built preferences will be deleted, including switched-off cards, and what stays. It warns that this cannot be undone. Focus starts on Cancel, and Delete is styled as destructive.
- **What is deleted:** every saved version of that one profile. Ratings, notes, company facts and the other profile stay. The feedback revision stays too, so after clearing the profile is "not built yet", not "outdated". A new build starts again at version 1.
- **Search directions** that pointed at a deleted version keep their record, but their link to the profile becomes empty. Everything happens in one transaction (`AppDb.clearPreferenceProfiles`).
- **While a build runs:** the button is disabled and `PreferenceService.clear` refuses with `E:preferencesBusy`.
- **IPC:** `preferences:clear`. After it, `preferences_changed` refreshes all windows.
- **Checks:**
  - 3 tests in `tests/preferences.test.ts`: only that kind deleted with ratings and revision kept, a direction link emptied, refused during a build;
  - `npm test` (215 passed), `typecheck`, `format:check` and `build` pass;
  - demo mode over CDP: the dialog opened with focus on Cancel, Delete removed the version, the card went back to "not built yet", and ratings and notes were unchanged.

This covers only the preference-profile part of Stage 10. The rest of Stage 10 (other data, "erase everything") is not done.

## 5. Addition: switching preference cards on and off

Every card of a built profile, company or job, has a checkbox. A switched-off card stays in the profile, dimmed and slightly blurred. It becomes readable again on hover or when opened. Above the cards the page shows how many are in use ("In use: 1 of 2").

- **Storage:** `preference_profiles.disabled_json` holds the indexes of the switched-off cards of that version (migration `20261201191722_preference_cards_disabled`, a plain `ADD COLUMN` with default `[]`). It is a user choice, kept apart from the model's answer. It does not change the feedback revision, so the profile does not become outdated.
- **Rebuild:** a card of the new version starts switched off when the previous version had a switched-off card with the same title (case and punctuation ignored). Earlier versions keep their own choice. Clearing the profile clears the choices with it.
- **Search:** `searchSignals(content, records, disabled)` leaves switched-off cards out, so Stages 5–6 get only the cards in use.
- **IPC:** `preferences:setEnabled(profileId, index, enabled)`. It refuses unknown profiles and card indexes (`E:notFound`, `E:badId`), and it is allowed during a build.
- **Checks:**
  - 3 tests in `tests/preferences.test.ts`: a switched-off card is left out of the signals and the profile stays up to date; the choice is carried over by title on rebuild; bad ids are refused;
  - `npm test` (218 passed), `typecheck`, `format:check` and `build` pass;
  - demo mode over CDP: the existing demo database migrated on start, and unticking a card dimmed it and saved `disabled: [1]`.

## 6. Decision: no version numbers in the UI

Date: 2026-12-01. The user sees one current profile per kind, company and job. The page shows the build date, the record count, the up-to-date state and the cards. Removed from the interface:

- the "Version N" line;
- the "Version N saved." message, which is now "Preferences saved.";
- the version count in the clear dialog.

Notices that said "this version" now say "this profile".

Storage is unchanged:

- every build is still saved as a new version;
- a failed build keeps the previous one;
- search runs will refer to an exact version;
- clearing deletes all versions.

A version history view is not planned. The decision is recorded in `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.5.
