# Directed search — Stage 3.7: managing preferences by hand

Date: 2026-12-02. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.7. Builds on `docs/DIRECTED-SEARCH-STAGE3.5.md`.

## 1. What the user gets

Both profiles, company and job, on **My preferences**:

- **Add my preference.** The user writes a text, picks **suggest more** (default) or **lower priority**, and saves. No model call, no rated records needed. An empty text cannot be saved (the button is disabled, and the app refuses it too); the limit is 500 characters.
- **One list per profile.** The user's own entries come first, then the generated cards of the latest build. Each entry has:
  - the on/off checkbox (unchanged from Stage 3.5);
  - the direction badge;
  - a small oval tag, **Custom / Своё** or **Generated / Сгенерировано**, separate from both.
- **Own entries** can be edited (text and direction), switched on/off, and deleted.
- **Generated cards** keep their Stage 3.5 details (conclusion, explanation, confidence, the records they rest on), and can now be deleted too.
- **Delete** takes a second click ("Yes, delete" / "Cancel").
- **Counter `N/10`** above the list. It counts own and generated entries, switched-off ones included. When the profile holds 10, the add button is replaced by a note: delete an entry to add one; switching off does not free a place.
- **Build button:** when own entries take all 10 places, it is disabled, with an explanation. The model is not called.

Switched-off entries stay visible and dimmed, and keep their place. Deleted entries are gone and free their place.

## 2. How it works

**Storage** (migration `20261201232953_custom_preferences`):

- `custom_preferences`: `kind`, `text`, `direction` (`more` | `less`), `enabled`, `created_at`, `updated_at`. Kept apart from model output; a build never touches it.
- `dismissed_preferences`: generated cards the user deleted, by title key (case and punctuation ignored, as for carried-over checkboxes), with title and conclusion. Unique per kind.
- `feedback_revisions.set_revision`: revision of the effective set of each kind. Every change to it moves it: on/off, delete, add, edit, a new build, a clean-up. Ratings and notes do not move it; they still move the feedback revision, which decides "outdated".

**Migration of existing data:** nothing is rewritten. Generated cards live in `preference_profiles.content_json` as before, and their origin is "generated" by where they are stored. The checkboxes in `disabled_json` stay as they were. Custom entries get no made-up basis or confidence.

**Effective set** (`src/shared/search/preferences.ts`):

- `preferenceItems(profile, custom, dismissedKeys)` gives the entries: own ones, then cards of the latest version whose title key was not deleted. The old section format gives own entries only.
- `searchSignals(items, records)` passes only switched-on entries of both origins. Custom ones carry `origin: 'custom'`, `confidence: null` and no basis: they are stated wishes, weigh more than a model conclusion, and are not hard rules.
- The search is not connected yet (Stages 5–6), but a prepared search preview already becomes outdated (`E:promptExpired`) when either set revision changes.

**Deleting a generated card** adds its title key to `dismissed_preferences`. The version's content (model output) is not rewritten; the card is hidden by key.

**Build** (`PreferenceService.build`):

1. Free places = 10 − own entries. If 0 → `{ status: 'no_room' }`, nothing is asked or saved.
2. The prompt asks for "1 to N" cards, strongest first. It also lists, as data, the user's own entries (do not repeat them) and the deleted suggestions (do not suggest them again, not even rephrased).
3. Validation refuses more than N cards. Repair asks once, as before.
4. On save, in one transaction:
   - cards whose title key was deleted are dropped;
   - the rest are cut to the free places counted again at save time. The user may have added entries during the build. The cut count is returned as `trimmed` and shown.
   - checkboxes are carried over by title, as in Stage 3.5.

A failed, cancelled or timed-out build saves nothing; own entries and choices stay.

**Clear profile:** deletes the built versions and the list of deleted suggestions. A next build may suggest those again; the dialog says so. Own entries stay.

**IPC:** `preferences:dismiss(profileId, index)`, `preferences:addCustom(kind, text, direction)`, `preferences:updateCustom(id, text, direction)`, `preferences:setCustomEnabled(id, enabled)`, `preferences:deleteCustom(id)`.

- `PreferenceState.items` holds the list.
- `PreferenceBuildResult` gains `no_room` and `trimmed`.
- New errors: `preferenceEmpty`, `preferenceTooLong`, `preferencesFull`.
- All of these are allowed during a build; the save re-checks the room.

**Demo adapter:** returns at most the free places.

## 3. Verification

- **Tests:** `tests/preferences.test.ts` gains 11 tests, and `tests/prompt-preview.test.ts` gains 1. All run on the fake adapter. They cover:
  - a custom entry without ratings and without a model call, passed to the search with no basis;
  - edit, on/off and delete; empty, too long and unknown are refused;
  - the limit on a custom/generated mix, switched-off included; deleting frees a place, switching off does not; the job profile has its own ten;
  - a rebuild: own entries and their state are kept, "1 to N" free places, own and deleted entries go into the prompt, a deleted card returned by the model is dropped, carried-over checkboxes still work;
  - more cards than free places → one repair;
  - 10 own entries → `no_room`, no call;
  - entries added during a build → the new cards are cut (`trimmed`);
  - a failed build keeps everything;
  - cards of earlier builds become generated entries with their checkboxes;
  - a clean-up keeps own entries and forgets deleted suggestions;
  - the set revision moves on every change and not on ratings; manual changes do not make the profile outdated;
  - a search preview expires after a preference change.
- The Drizzle schema test checks the new tables and the new column against the migrated database.
- `npm test` (266 passed), `typecheck`, `format:check` and `build` pass.
- **Demo app** (separate data folder, Playwright over Electron): added two own company preferences, one with lower priority. Checked the Custom tags, the `2/10` counter, the disabled Save on empty text, the dimmed switched-off entry, the inline edit form and the two-step delete. Generated cards in the running app were not checked by hand; tests cover them.

## 4. Not done here

- Using the set in the search, and showing conflicts with hard rules: Stages 5–6. The contract (`searchSignals`) and the preview revision are ready.
- Moving the lists into the Companies and Found jobs tabs: item 7.4 of the plan.
- A way to bring back a deleted suggestion other than clearing the profile: not asked for.
