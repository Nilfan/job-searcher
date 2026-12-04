# Directed search — Stage 8: ranking and explaining the results

Date: 2026-12-04. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 8.

## 1. What the user gets

**Three separate parts for every found job.** They are shown as three labelled chips in every jobs list:

| Chip                                                | Values                              | Made by                                                                |
| --------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------- |
| Rules / Условия                                     | met · unclear · broken              | The app: the hard rules, the countries, the work-authorization demand. |
| Model's interest estimate / Оценка интереса моделью | high · medium · low · unknown       | The model, from the resume, wishes, preferences, areas and direction.  |
| Vacancy is open / Вакансия открыта                  | confirmed · partial · not confirmed | The app: open with evidence, and an eligible country with evidence.    |

The interest chip's tooltip says it is an estimate used to order the results, not the user's stars and not a chance of being hired. There is no numeric score.

**"Why this job"** (first section of a job's details):

- the rule fit with the reason: a broken or unclear rule, no or unconfirmed countries, a demand for an existing right to work;
- each hard rule: met ✓, violated ✗ or unclear ?, with the reason;
- the match with the run's direction;
- the preferences and interest areas the job speaks for (+) or against (−), each with its own text, its kind (company preference, job preference, interest area) and the reason;
- the interest level with its reasons;
- the confirmation;
- what stays unknown: work authorization, availability in the countries, salary, whether the posting is open.

The brief, salary, stack, validity, statuses and the new / seen before / updated badge are shown as before.

**Search results:**

- **Ordered from the best match:** rule fit, then interest, then confirmation. A note above the list says so.
- **Fewer jobs than the limit:** when a run ends with fewer new jobs than its limit (and not because of the limit), the summary says "New jobs: N of the limit M. The search does not relax your rules or add weaker matches to fill the limit." It sits next to the stop reason.
- **Companies to watch (n):** companies that fit the direction, preferences or areas but had no matching open role. They are listed apart from the jobs, with a reason and stars to rate them.
- **Your feedback:**
  - asks to rate jobs and companies with stars, because the stars, not the model's estimate, teach the preferences;
  - shows each preference profile as not built yet, outdated after your ratings (rebuild it), or up to date, with a link to it.

**Found jobs:** an **Order** selector: Newest first (as before) or Best match first.

**Companies:**

- a **Watching (n)** filter;
- a **Watching** badge in the list;
- the reason and date on the card.

## 2. How it works

**The model's part** (`JobFinding.assessment`, `src/shared/search/result.ts`):

- `interest` and `interestReasons`;
- `direction` (`matches` / `partly` / `no` / `not_applicable`) with a reason;
- `preferences[]`: `id`, `supports` / `against`, reason. The prompt numbers the preferences and areas: C1… company preferences, J1… job preferences, A1… interest areas (`preferenceRefs`, `src/main/search/prompt.ts`);
- `hardRules[]`: one entry per hard rule, with `met` / `violated` / `unclear` and a reason.

**The prompt** has a new section, "Assessment of every reported role" (`assessmentRules`), shared with "Verify vacancy". It says:

- the three parts never make up for one another;
- a role that violates a hard rule goes to `rejected` with the new reason `hard_rule`;
- interest is an estimate for ordering, never a number or a hiring chance;
- only listed ids may be cited.

The output section asks for jobs ordered from the best match and repeats that weak roles are never added to reach the limit.

**The app's rules** (`src/main/search/assess.ts`, `decide` in `src/main/search/service.ts`):

- **A violated hard rule drops the role**, whatever its interest. It goes to Dropped jobs as `hard_rule`, with the rule named, and takes no place under the limit. "Verify vacancy" keeps the role, because the user added it by hand, and reports the rule in its notes.
- **Rule fit** (`assessFinding`):
  - `violates`: a violated rule, or no candidate country;
  - `unclear`: an unclear rule, unclear countries, or a demand for an existing right to work;
  - `fits`: otherwise.
- **Confirmation:**
  - `confirmed`: open with liveness evidence, and an eligible country with evidence;
  - `partial`: open without that;
  - `unconfirmed`: anything else.
- **Preferences:** cited ids are resolved against the run's own list. Unknown or repeated ids are dropped.
- **Ranking** (`rankJobs`, `src/shared/search/assessment.ts`): rule fit, then interest, then confirmation. A violation stays below every role that fits or is unclear. Jobs without an assessment go last.
- **The limit** is the one confirmed in the launch dialog (Stage 5). Stage 8 adds no quota of its own.

**Companies to watch:** each batch may report `batch.watchCompanies` (company, website, reason). `saveBatch`:

- leaves out companies blacklisted for this run and companies with a job stored in the same batch;
- creates the card when missing (origin `search`, status unchanged);
- fills an empty website;
- sets `watch_json` (reason, date, run).

When a job of a watched company is stored later, the watch ends. A run's watched companies are kept in its batch records and returned as `RunSummary.watch`.

## 3. Storage

**Migration `20261204132849_assessments_watch`:** `companies.watch_json`.

**`job_assessments`** (created in Stage 1, filled for the first time) holds one row per job and run:

- interest, rule fit and confirmation;
- the interest reasons;
- in `components_json`: the direction, the resolved preferences, the hard rules and the rule-fit notes;
- version `stage8-1`.

`JobRow.assessment` is the latest. A run's jobs carry the assessment of that run. "Verify vacancy" stores one without a run.

Findings stored before Stage 8 read with an empty assessment (`upgradeStoredFinding`). Their jobs show "No assessment".

User stars, notes, statuses and dates are never written from an assessment.

## 4. Checks

- `tests/ranking.test.ts`:
  - a violated rule is dropped despite high interest and takes no place;
  - rule fit, interest and confirmation are kept apart;
  - preference ids are resolved and an unknown id is dropped;
  - ranking order;
  - an assessment per run that leaves the stars untouched;
  - the prompt's new section;
  - companies to watch: blacklisted ones and ones with a job are left out, and a later job ends the watch.
- `npm run ui:check-ranking`: the whole flow in the built app in demo mode. It covers:
  - the fewer-than-limit line and the ranking note;
  - the three chips and "Why this job";
  - companies to watch with stars, and the feedback block;
  - Best match in Found jobs;
  - the Watching filter and the card reason in Companies;
  - Russian in a compact window.

**Not checked:** a real Codex call. How well the model fills the assessment, cites ids and reports companies to watch on real pages is untested.
