# Directed search — Stage 3.9: clearing data, empty sections, returning dropped jobs

Date: 2026-12-02. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.9 (moved there from the former Stage 10).

## 1. What the user gets

### Clearing data

**Settings → Data** has one button per part:

- **Clear companies:** cards, ratings, notes, basic information, sources and list statuses, the blacklist included. The dialog warns separately about the blacklist.
- **Clear found jobs:** ratings, notes, application statuses and dates, briefs, salary facts and model assessments.
- **Clear dropped jobs.**
- **Clear search history:** runs, search directions and research steps.
- **Clear preferences and industries:** built versions of both profiles, the user's own preferences, deleted suggestions and industries.
- **Clear schedules.**
- **Erase all data:** all of the above, plus the resume, wishes and search rules.

**Other places to delete from:**

- **About me & resume** has a **Clear** card with separate buttons for the resume (text and the stored copy of the file), the wishes, and the search rules. It replaces the old "Remove" button of the resume card, which used a browser `confirm`.
- **A company card** has **Delete company**.
- **The expanded row of a found job** has **Delete job**.

**Every action goes through one confirmation dialog** (`shared/ui/ConfirmDialog`). The dialog shows:

- what is deleted, with counts read from the database just before it opens;
- what stays;
- that it cannot be undone.

Focus starts on **Cancel**, and the confirm button is the danger one. **Erase all data** also needs the word **ERASE** (RU: **СТЕРЕТЬ**) typed in. The dialog says what stays: the ChatGPT sign-in, the interface language, the theme and the model choice. These live outside the database.

**When a clear button is disabled:**

- the part is empty ("Nothing to clear");
- a ChatGPT task that reads or writes that part is running. The tooltip names the task, so a request that ends later cannot bring the deleted data back.

| Part                  | Blocked while running                                 |
| --------------------- | ----------------------------------------------------- |
| companies, found jobs | search, building preferences, company fill, job check |
| dropped jobs, history | search                                                |
| preferences           | search, building preferences                          |
| resume, wishes, rules | search, job check                                     |
| schedules             | search                                                |
| all                   | search, building preferences, company fill, job check |

A chat reply blocks nothing: it stores no data.

### Empty sections

- **Found jobs** and **Dropped jobs** in the menu are greyed out when the database has no such records. The counts come from the main process, not from table filters.
- The item stays focusable (`aria-disabled`) and its tooltip explains the next step.
- Availability updates right after a search, a clear, a delete or a return.
- If the open section becomes empty, the app switches to **Search** and shows a notice that says why.
- **My preferences** is still its own menu item, so preferences stay reachable without jobs. Moving them into tabs (plan §7.4) is not done.

### Returning dropped jobs

- **Add to jobs** works as before. It returns one job without a copy and keeps its brief, sources, ratings, notes and dates.
- Returned entries are hidden by default ("Hide returned"); the history stays.
- For a job dropped because its company is on the blacklist, the reason cell now says whether that still holds:
  - "still on your list (…): later searches drop its jobs again";
  - "because of your application statuses; change them to lift it";
  - "no longer on your list".
- **Lift exclusion…** is offered only when the user set that blacklist status by hand. The dialog says that only this status is removed and that other rules still apply to later searches. The user ticks which dropped jobs of the company return (all by default). Returned jobs are not marked as verified.
- A status that follows the application statuses is never lifted here (`E:notManualExclusion`).

## 2. How it works

**Shared contract** (`src/shared/data.ts`): `DATA_PARTS`, `DataSummary` (counts per part) and `BLOCKED_BY` (part → ChatGPT task kinds).

**Database** (`AppDb`, "clearing data on request"). Each operation runs in one transaction and leaves no broken reference:

- **Found jobs** (`clearJobs`, `deleteJob`):
  - `run_jobs`, salary facts and model assessments of the jobs are deleted;
  - a dropped job's `restored_job_id` and `restored_at` are cleared, so it can be added again;
  - the company status is derived again, so a status that followed application statuses is lifted;
  - the job feedback revision is bumped if a rated or noted job was deleted.
- **Companies** (`clearCompanies`, `deleteCompany`):
  - `jobs.company_id` is set to null; the next search finds or creates the card again (`upsertJob` already did that for a missing link);
  - salary facts that also belong to a job keep the job and lose the company; company-only facts are deleted;
  - the company feedback revision is bumped if a rated or noted company was deleted.
- **History:** research steps, directions, run links, runs and series are deleted. `job_assessments.run_id`, `schedules.last_run_id` and `dropped_jobs.last_run_id` are set to null.
- **Preferences:** the profile links of directions are set to null. Versions, own preferences, deleted suggestions and industries are deleted, and both set revisions are bumped (a prepared search preview becomes outdated).
- **`clearWishes`:** countries, minimum salary and wishes; the currency stays.
- **`clearCriteria`:** no rules, never the old defaults.
- **`clearAll`:** every part plus schedules and the profile fields, in one transaction. Both feedback revisions are bumped.

`DataService` (`src/main/data/service.ts`):

- checks `BLOCKED_BY` against the AI gate (`E:dataBusy`);
- runs the operation;
- deletes the stored resume files (the folder stays);
- broadcasts the events for the part.

**New events:** `dropped_changed`, `history_changed` and `profile_changed`. The stores of dropped jobs, the last run and the profile reload on them. The last run also reloads on `jobs_changed`, so its job list does not show deleted jobs.

**IPC:**

- `data:summary` and `data:clear(part)`;
- `companies:delete(id)` and `jobs:delete(id)`;
- `dropped:liftCompanyExclusion(companyId, droppedIds)`.

`profile:removeResume` now goes through the data service.

**Returning:**

- `DroppedJob.companyNow` gives the company card's current status and its source, by exact normalized name.
- `liftCompanyExclusion` (`src/main/search/dropped.ts`) refuses unless the status is a hand-set `rejected` or `excluded`. It clears that status and runs `restoreDropped` for the chosen jobs of that company only.

**Forms on About me** are keyed by the saved values, so a clear from Settings or another window resets them.

## 3. Verification

- **Tests:** `tests/data-cleanup.test.ts` has 11 tests:
  - the summary counts;
  - **clear found jobs:** what goes; companies, a hand-set blacklist status and company ratings stay; a status set from applications is lifted; the revision is bumped; a dropped job can be added again without a copy; no broken references; events;
  - **clear companies:** jobs keep name and feedback; job salary facts stay; the revision is bumped; a search links the job again;
  - dropped jobs, history (schedule run link nulled), preferences (set revision bumped, ratings stay) and schedules each touch only their part;
  - resume text and file copy, wishes and rules, separately;
  - deleting one company or one job; unknown ids are refused;
  - **erase all:** every table empty, the profile reset, the file copies gone, works again from empty;
  - **rollback:** a failing step inside "erase all" leaves everything as it was and sends no events;
  - **refused while ChatGPT works:** a search blocks; a chat does not; a company fill blocks companies but not history;
  - **lifting:** a hand-set exclusion is lifted and only the chosen jobs of that company return, with rating kept and no copy on repeat; a status from applications is not lifted.
- `npm test` (296 passed), `typecheck`, `format:check` and `build` pass.
- **Demo app** (Playwright over Electron, a copy of the demo data, the fake adapter):
  - the menu item was disabled at the start and enabled after a demo search;
  - **Clear found jobs** from Settings while on Found jobs: the dialog showed the counts and focus was on Cancel; afterwards the app moved to Search with the notice, and the item was disabled again;
  - **Erase all data:** the button stayed disabled until ERASE was typed; afterwards About me was empty;
  - **lifting:** excluding a found company and searching again dropped its job; "Lift exclusion…" lifted it and returned the job, and the returned row was hidden.
- **Fixed during the check:**
  - the last run kept listing deleted jobs;
  - a stale "Resume text saved" message stayed after erasing;
  - the lift dialog inherited `nowrap` from the table cell.
- **Not checked:** the Russian UI.

## 4. Not done here

- Plan §7.4 (preferences as tabs of Companies and Found jobs). When it is done, a disabled Found jobs item must not hide the job-preferences tab: keep a direct link to it.
- A manual exclusion of a single job does not exist in the app. The only manual exclusion is a company list status, and that is what "Lift exclusion" covers.
- Industries have no UI yet. They are cleared with preferences.
