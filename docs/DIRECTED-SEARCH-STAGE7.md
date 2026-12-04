# Directed search — Stage 7: posting checks, briefs and expected salary

Date: 2026-12-04. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 7.

## 1. What the user gets

**Posting checks during a search** (and in "Verify vacancy"):

- The search reads the employer's own posting and fills a **brief**:
  - level;
  - team or product area;
  - responsibilities;
  - conditions (contract, on-site days, travel, relocation);
  - what the posting does not say.
- The app keeps these validity states apart:

  | Validity             | When                                                                     |
  | -------------------- | ------------------------------------------------------------------------ |
  | `open`               | Positive evidence that the posting is open.                              |
  | `unconfirmed`        | The posting was read, but nothing confirms it is open.                   |
  | `source_unavailable` | The posting could not be opened (403, timeout, JavaScript-only page).    |
  | `closed`             | Positive evidence that applications are no longer accepted.              |
  | `wrong_location`     | The role is open, but every candidate country is `not_eligible`.         |
  | duplicate            | Recognized by the app itself (same ATS id or URL). Never a separate job. |

- **A closed or wrong-location job is kept as an example.** It is stored with its validity, outside the active selection: closed jobs are hidden by default in Found jobs. It does **not** take a place under the run's job limit.
- **A salary stated in the posting** is stored with the job, as before. A job without salary is stored with its description, stack and brief. No salary research runs automatically.
- The frontend/backend balance is still a level with evidence. Never a percentage.

**Jobs → Found jobs: Fill Expected Salary** (RU: «Уточнить ожидаемую зарплату»):

- A checkbox on every row, and a header checkbox for every job in the current filtered list. Ticking changes nothing about the job: not its stars, validity or application status.
- The toolbar always shows, right of the filters:
  - **Selected: N**;
  - **Clear selection**;
  - the **Fill Expected Salary** button.

  Without a selection, "Clear selection" and the button are disabled, and the button's tooltip says to tick jobs first.

- **The dialog** shows, before anything runs:
  - what the lookup does, and that it uses the ChatGPT plan;
  - which jobs will be researched;
  - which are skipped because their salary is already known. They stay in the table; only this lookup leaves them out;
  - the model and reasoning (a light model from the catalog is suggested; the search model in settings is not changed).

  When every selected job has a salary, the dialog says so and the Start button is disabled. The model is not called.

- **Progress card:** each job is waiting, looking up, found, not found (insufficient data), skipped, error or cancelled. A Stop button cancels the run. At the end: "found N, not found N, skipped N, errors N". The floating running badge shows the progress too, and opens Found jobs.

**Salary in the list and in the details:**

- **The row** shows the strongest known amount (posting first), with its basis label and, when the user set a minimum salary in About me, a comparison. With nothing known it shows "Salary unknown", or "Insufficient data / salary unknown" after a research that found nothing.
- **Basis labels:**

  | Label                                             | Meaning                                                                                       |
  | ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | Salary from the posting / Зарплата из объявления  | Stated in this job's own posting: the employer's offer.                                       |
  | Similar-role reference / Ориентир по похожей роли | Published pay of a comparable role (same company first, else another employer). Not an offer. |
  | Regional reference / Региональный ориентир        | Published statistics for a comparable role in the region. Not an offer.                       |
  | Estimate / Оценка                                 | Kept from a search made before Stage 7. Salary research never produces it.                    |

- **The details** show every amount:
  - range, period, component (base, bonus, equity, TC, B2B), country, level, basis and confidence;
  - for a reference: "A reference, not a salary offer for this job", what it was compared with or the sample, the differences, and the date of the data;
  - the quote, the source link and the date it was checked;
  - the outcome of the last salary research.

- **Comparison with the wish** is deterministic (`compareSalary`):
  - It uses the strongest basis present, base pay over total compensation.
  - Only amounts per year in the wish's currency are compared. Another currency, period or compensation type gives "cannot compare". There is no currency conversion.
  - A comparison made from a reference says "(by a reference)".
  - It is information only. An unknown or low salary never hides or rejects a job.

## 2. How the salary research works

**Service** (`src/main/salary/service.ts`), modelled on the company fill of Stage 3.6:

- **Plan:** `plan(ids)` lists the targets (no salary facts at all) and the skipped jobs (any salary fact, from the posting or from earlier research). No model call.
- **Run:** `fill(ids, { model, effort })` runs at most `SALARY_CONCURRENCY = 2` jobs at a time, at most 50 per run. Each job gets:
  - its own session with **web search on**;
  - the chosen model and effort;
  - a 6-minute timeout;
  - one repair request at most.
- **Before each lookup** the job is read again. A job that got a salary meanwhile is skipped.
- **Before saving** the check runs again inside the save transaction: a salary that appeared during the request is never overwritten (the job is reported as skipped, and nothing is stored).
- **Errors:** a usage limit or a sign-in error stops the run; jobs not reached are marked cancelled. Cancel saves nothing for the job in progress. Every job already saved stays saved. An error is recorded on the job (`salary_research_json`, outcome `error`); its amounts, if any, are untouched.
- It never runs a job search or a company fill. The AI gate kind is `salary`. Clearing jobs or wishes is refused while it runs.
- **IPC:** `salary:plan`, `salary:fill`, `salary:state`, `salary:cancel`. **Event:** `salary_state`. Main accepts only a model from the catalog and one of that model's efforts.

**Prompt** (`src/main/salary/prompt.ts`). The input is the stored job: company, website, title, URL, level from the brief, the job's countries (or, when the posting states none, the candidate's), locations, stack, responsibilities and summary.

- **Order:**
  1. the job's own posting;
  2. comparable roles at the same company in the same country;
  3. published regional data;
  4. only then, comparable roles of other employers, with the differences named.
- **Budget:** about 6 searches and 8 pages.
- Every number must be found in a source, with a verbatim quote. No computing, averaging or guessing, and nothing from the model's knowledge, the wishes, the company name or the stack.
- Aggregators' generated estimates are not evidence.
- Other countries are left out. Components stay separate. No currency or period conversion.
- With nothing usable, the answer is `insufficient` with no amounts.

**Validation** (`src/main/salary/validate.ts`):

- the strict schema `SalaryResearchAnswer` (`src/shared/search/salary.ts`);
- `found` has amounts; `insufficient` has none;
- every amount has an http(s) source and a quote, at least one positive number, min ≤ max, and a 3-letter currency;
- **the country must be one of the job's countries** (else the candidate's). A US range for a job in Germany is refused;
- a comparable role names what it is compared with; regional data names its sample.

A failed check gets one repair ask; a second failure is an error for that job only.

## 3. Storage

**Migration `20261204130550_salary_research`** (two `ALTER TABLE … ADD`, no data rewritten):

- `jobs.salary_research_json`: the outcome of the last research (`found` / `insufficient` / `error`, date, message, model). It is not a salary: an `insufficient` job is researched again next time.
- `salary_facts.basis_json`: for researched references, the comparison, sample, differences and the date of the data.

Researched amounts go to the existing `salary_facts` table with `origin = 'research'`:

| Basis in the answer | Stored `kind`       |
| ------------------- | ------------------- |
| `posting`           | `job_posting_range` |
| `comparable_role`   | `comparable_role`   |
| `regional`          | `market_reference`  |

Base, bonus, equity and TC are separate rows. Each row keeps its period, currency, country, level, source, quote, date and confidence. A later search replaces only `origin = 'finding'` rows, so researched rows stay.

**`AppDb` additions:**

- `hasSalary`;
- `applySalaryResearch`: one transaction; re-checks, then saves the amounts and the outcome. The brief, stars, note, status, dates and validity are never touched;
- `recordSalaryError`;
- `JobRow` gains `salaries` and `salaryResearch`; `SalaryFact` gains `basis`.

**Search answer schema** (`src/shared/search/result.ts`):

- `JobFinding.posting` (level, team, responsibilities, conditions, unknowns);
- `Liveness.status` gains `source_unavailable`.

Findings stored before Stage 7 read with empty posting facts (`upgradeStoredFinding`). `findingValidity` (`src/main/search/validity.ts`) maps a finding to its validity. A validity the user set is replaced only by positive evidence: `open`, `closed` or `wrong_location`.

## 4. Checks

- `tests/salary.test.ts`:
  - validation: other country, missing source or quote, guessed numbers, basis explanations, found/insufficient;
  - plan and skip of a known salary, all-known without a model call;
  - `insufficient` is stored without a number and researched again;
  - user data kept;
  - a salary that appeared during the request;
  - an error for one job only, cancel keeping earlier jobs, usage limit stopping the run;
  - the prompt and the demo answer;
  - `compareSalary`.
- `tests/batched-search.test.ts`: a closed job is stored as an example outside the limit; the validity states; the brief from posting facts.
- `npm run ui:check-salary`: the whole flow in the built app in demo mode. It covers:
  - selection, counter and select-all;
  - the controls always shown, disabled without a selection;
  - the dialog with research and skip lists;
  - the progress card;
  - the basis label in the row;
  - the details;
  - Russian in a compact window without sideways scroll.

**Not checked:** a real Codex call (salary research or a search with the new posting facts). Real pages and real answers were not tried.
