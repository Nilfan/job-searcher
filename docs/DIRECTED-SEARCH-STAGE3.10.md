# Directed search — Stage 3.10: company statuses in a clear order

Date: 2026-12-03. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.10.

## 1. What the user gets

Every company has exactly one of five statuses. They are listed in the same order everywhere: the card, the table row and the status filter.

| Order | Value       | EN          | RU               | Meaning                                   | Repeat searches                            |
| ----- | ----------- | ----------- | ---------------- | ----------------------------------------- | ------------------------------------------ |
| 1     | `known`     | Known       | Известна         | Saved, no application yet (initial state) | Not a ban; only new roles are reported     |
| 2     | `applied`   | Applied     | Отклик отправлен | The user applied to a job there           | Not a ban                                  |
| 3     | `interview` | Interview   | Собеседование    | Interviews are in progress                | Not a ban                                  |
| 4     | `rejected`  | Rejected me | Получен отказ    | The employer rejected the user            | **Blacklist:** its jobs are always dropped |
| 5     | `excluded`  | Excluded    | Исключена        | The user explicitly excluded the company  | **Blacklist:** its jobs are always dropped |

- **No "Not on the list" option.** A new company (added by hand or found by a search) starts as **Known**.
- **No reason field.** Choosing a status never asks for a reason. The note on the card stays as it was.
- **The order is for display only.** A status never moves down the list on its own. **Excluded** is the user's own decision. It is not the step after **Rejected me**. The card says this under **How statuses affect searches**.
- **The card explains the search effect.** Under the status select, the card shows the meaning of the chosen status and whether it blocks repeat searches. **How statuses affect searches** lists all five.
- **Ambiguous name is now a separate checkbox on the card**, no longer a status: "Ambiguous name: searches never merge it with similar names". When it is set, the card header shows an **ambiguous name** badge.
- **Old reasons are kept as history.** A reason saved before 3.10 is shown read-only under the status: "Earlier status reason (kept for history, not used by searches)".
- **Companies list filters.** **On the list** is gone. A **status** select (Any status + the five, with counts) now sits next to All / Rated / Not rated.

## 2. Automatic changes from jobs

The rule over a company's job application statuses keeps working as before:

- any job is in **interview** → Interview;
- otherwise, any job is **applied** → Applied;
- otherwise, all jobs are **rejected** → Rejected me.

What this means:

- **A rejection for one role never hides an active interview or application for another.** `tests/job-company-status.test.ts` covers this.
- **The newest job status wins over a status set by hand.** The exception is **Excluded**: job statuses never change or lift it.
- **When the rule no longer applies**, a status that the rule set returns to **Known**. A status set by hand stays.
- **A status set by hand that equals the rule's result stays "manual".**
- The **auto** badge still marks a status that was set from jobs.

**Lift exclusion…** in Dropped Jobs (Stage 3.9) now returns the company to **Known** instead of "no status". It is still offered only for a Rejected me / Excluded status set by hand.

## 3. Effect on searches

| Status             | Sent to the prompt                 | App-side rule                                                       |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------- |
| Known              | yes, `"known"`                     | none; already stored roles are excluded by the seen-jobs list       |
| Applied, Interview | yes                                | none                                                                |
| Rejected me        | yes                                | a job is never stored; it goes to Dropped Jobs as `company_on_list` |
| Excluded           | yes                                | same as Rejected me                                                 |
| ambiguous name     | `ambiguousName: true` on the entry | names are matched exactly in any case                               |

- **The blacklist is unchanged:** `BLACKLIST_STATUSES = ['rejected', 'excluded']`. Renaming or reordering the statuses did not lift any ban.
- **Rejected me and Excluded stay distinct.** The prompt calls the first "the employer rejected the user" and the second "the user excluded the company".
- **Status reasons are no longer sent to the model.**
- **Every company is now listed in the prompt, because every company is at least Known.** Before 3.10, companies with no status were left out. Bounding the size of this block belongs to Stage 6.

## 4. Data

Migration `drizzle/20261203141451_company_statuses_3_10` rebuilds `companies`:

- `status` is `NOT NULL DEFAULT 'known'`. Its CHECK allows only the five values. The partial index covers `status <> 'known'`.
- Old values are mapped as follows:
  - `NULL` → `known`, with no source;
  - `known` → `known`, keeping its source;
  - `needs_clarification` → `known` with `name_ambiguous = 1`, with no source;
  - `applied`, `interview`, `rejected` and `excluded` stay as they are, with their source.
- New column `name_ambiguous` (boolean, default false).
- `reason` stays in the table as history. It is exposed read-only as `CompanyRecord.legacyReason` and never written again.
- Nothing else changes: ids, job links, ratings, notes, basic information, facts and dates.

## 5. Contracts

- `COMPANY_LIST_STATUSES` is ordered `known, applied, interview, rejected, excluded`.
- New constant: `DEFAULT_COMPANY_STATUS`.
- `CompanyRecord`:
  - `status` is never null;
  - `reason` is replaced by `legacyReason: string | null`;
  - new field `nameAmbiguous: boolean`.
- `CompanyListEntry` is `{ name, status, ambiguousName? }`, with no reason.
- IPC:
  - `companies.setListStatus(id, status)` no longer takes a reason. Null is refused with `E:unknownStatus`.
  - New: `companies.setNameAmbiguous(id, ambiguous)`.
- The basic-information fill's own `needs_clarification` outcome (`lastFill`) is unchanged. It does not set the ambiguous-name mark.

## 6. Checks

`npm test`: 327 tests pass. `npm run typecheck`, `npm run build` and `npm run format:check` also pass. The new and updated tests cover:

- **Migration from old data:** empty, known, `needs_clarification`, rejected and excluded statuses; job links, ratings and notes kept; reasons not sent to the prompt; NULL and old values refused by the CHECK.
- **The ambiguous-name mark:** independent of the status, and present in the prompt.
- **Several jobs:** a rejection plus an interview gives Interview; Excluded is never lifted by job statuses.
- **Statuses set by hand:** no reason needed; a manual status stays manual when the rule agrees.
- **Lifting an exclusion from Dropped Jobs.**

**Not checked:** the UI was not looked at in the running app (EN/RU strings were reviewed in code only).
