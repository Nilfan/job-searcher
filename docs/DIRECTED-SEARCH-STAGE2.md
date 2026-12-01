# Directed search — Stage 2: companies and user ratings

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 2. Builds on the v8 schema (`docs/DIRECTED-SEARCH-STAGE1.md`).

## 1. What the user gets

**Companies section** (new menu item between "Found jobs" and "Dropped jobs"):

- **Add a company by name only.**
  - No website is needed, and nothing is looked up on the web.
  - A name that matches an existing card after removing legal suffixes and punctuation is refused, with the existing name shown (`Acme` vs `Acme GmbH`). Similar but different names stay separate (`Peec AI` vs `Peak AI`).
- **List.** Filters: all, rated, not rated, on the status list. There is also a name search and the job count per company.
- **Company card** contains:
  - **My interest:** 1–4 stars, with the scale explained next to them, and a reminder that a low rating is not a blacklist.
  - **My note:** why I gave this rating.
  - **What is known:** website, product, industry, product type, tasks, stack (confirmed or not), hiring geography, sources with dates, and the facts that were looked for but not found. Missing facts are shown as "unknown". A card added by name says that nothing is known yet.
  - **Status list:** not on the list, rejected me, excluded, known, or needs clarification, plus a reason. The hint explains that only "rejected" and "excluded" are a blacklist.
  - **Jobs at this company:** each with its validity, its application status, and its own 1–5 stars.

**Found jobs:**

- **Under the company name:** "My interest" with 1–5 stars, and a validity badge (open, not confirmed, closed, wrong location, duplicate, source unavailable, not checked).
- **In "Details":** a validity selector and a note field ("why this rating"), above the existing search details.

All four kinds of information are stored and shown separately:

- interest (stars),
- validity,
- application status,
- company blacklist.

Changing one never changes another.

## 2. Stars

`shared/ui/StarRating` is a radio group with a single tab stop:

| Key                    | Action                                                                 |
| ---------------------- | ---------------------------------------------------------------------- |
| ← / → (↓ / ↑)          | Previous / next value; ← at 1 stays at 1 (clearing is always explicit) |
| Home / End             | Lowest / highest value                                                 |
| 1…N                    | That value                                                             |
| Delete / Backspace / 0 | Clear                                                                  |

Every star has an accessible name taken from its scale label (e.g. "4 — very interested"). The group is named after the company or job. The × button clears the rating and is labelled "Clear rating" / "Снять оценку". All labels exist in English and Russian.

## 3. Main process

| IPC                                          | DB method                                        | Notes                                                                         |
| -------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------- |
| `companies:list`                             | `listCompanyRecords()`                           | Cards with `jobCount`                                                         |
| `companies:add`                              | `addCompany(name)`                               | Errors: `companyNameEmpty`, `companyNameTooLong` (limit 200), `companyExists` |
| `companies:setRating` / `setNote`            | `setCompanyRating` / `setCompanyNote`            | Never change the list status                                                  |
| `companies:setListStatus`                    | `setCompanyListStatusById`                       | `null` removes the company from the list and clears the reason                |
| `jobs:setRating` / `setNote` / `setValidity` | `setJobRating` / `setJobNote` / `setJobValidity` | Ratings, notes, status and dates survive validity changes and re-observation  |

- **Events.** Company changes broadcast `companies_changed`; job feedback broadcasts `jobs_changed`. The company store also reloads after a search, because a search can create cards.
- **Linking found jobs.** A found job is linked to the card with the same normalized name. If no such card exists, one is created with origin "search". User fields on the card (name, origin, rating, note) are never overwritten.

## 4. Other changes

- **zod kept out of the renderer.** The feedback enums moved to `src/shared/search/feedback.ts`, which has no zod import. `records.ts` re-exports them. Without this, the renderer bundle grew by about 170 KB.
- **`JOB_SEARCHER_DATA_DIR`.** In demo mode only, this variable puts the app's data in a throwaway folder, so UI checks don't touch the real demo data.

## 5. Verification

- **Automated tests:**
  - `tests/companies-feedback.test.ts` covers:
    - adding by name only;
    - refusing duplicate, empty and too-long names;
    - no merging of similar names;
    - list status by id, which keeps the rating and note;
    - a blacklist set by hand drops jobs in the next search;
    - a search linking to a card added by hand without overwriting it;
    - a new card created by a search;
    - job and company ratings staying independent;
    - star keyboard logic;
    - no zod in the feedback enums.
  - Earlier stages cover rating limits, survival of feedback across re-observation and validity changes, and the triggers.
- **Project checks:** `npm test` (124 passed), `npm run typecheck`, `npm run format:check` and `npm run build` all pass.
- **Real app, demo mode.** The app ran with a throwaway data folder and was driven over CDP:
  - added "Acme Labs" by name; the card opened, with all facts shown as unknown;
  - rated it 3 with the mouse, then → moved it to 4, and focus followed the chosen star;
  - on "Found jobs", gave a job 5 stars, saved a note, and set its validity to closed. Rating and note were kept.
  - Screenshots were checked in English (both pages) and Russian (Companies page).
- **Layout fix not seen in the final build.** The interest column first made the jobs table wider than the window. The stars were then moved under the company name and the × clear button replaced the text link. This final layout passed the build, but was not seen in a screenshot: the app was closed during the session.

## 6. Follow-up (after Stage 3): job validity and company status

**Job validity:**

- **New value.** `not_found` ("does not exist"): a wrong link, or a posting that was never published. Its data is not trusted.
- **Edited in the row.** Validity is now a compact select in the job row of Found jobs. The "Details" section shows the reason, and whether the value was set by hand.
- **Hidden by default.** Closed and non-existent jobs are hidden, like unsuitable ones. The checkbox "Show closed and non-existent jobs (n)" shows them.
- **A later search respects a hand-set value.** `jobs.validity_source` is `search` or `user`. A value set by hand stays when a later search finds the job again, unless the posting gives positive evidence (open with confirmation, or closed). Before this change, any re-observation overwrote it, even with "unconfirmed".
- **Non-existent jobs feed no profile.** A `not_found` job is not an example for the job preference profile; closed jobs still are. Marking a rated job as non-existent, or back, makes that profile outdated.

**Company list status:**

- **Edited in the row.** The status can be changed right in the Companies table. The reason can still be added in the card.
- **New statuses.** "I applied" (`applied`) and "Interview" (`interview`). Neither is a ban. For the search prompt they work like "known": only new roles are reported.
- **Status follows the jobs** (`AppDb.deriveCompanyStatus`, run whenever a job's application status changes):
  - any job in interview → company "Interview";
  - otherwise, any job applied → "I applied";
  - otherwise, every job rejected → "Rejected me", which is the blacklist: future searches drop this company's jobs.
- **Who set it.** `companies.status_source` is `manual` or `jobs`. A status set by the rule is marked "auto" in the UI and the card. When the rule no longer applies, a status it set is removed, and one set by hand stays. A newer job-status change overrides a hand-set status; changing the status by hand afterwards makes it manual again.
- **The rule never touches "Excluded".** That is the user's explicit ban.
- **No backfill.** Company statuses are not recomputed for existing data. The rule runs only when a job's status changes.

**Migration** `company_status_from_jobs_and_validity_not_found`:

- Rebuilds `companies` and `jobs` (new CHECK lists, new columns). All rows are copied.
- Statuses that already existed are marked `manual`.
- A validity set in the app before has the reason "Set by me" or "Указано мной"; it is marked `user`.
- On copies of the real and demo databases, all data and the 9 indexes were kept, and no foreign key broke.

The CHECK lists of the frozen migration v8 are now written out literally (`legacy.ts`). Extending the enums can no longer change v8 after the fact.
