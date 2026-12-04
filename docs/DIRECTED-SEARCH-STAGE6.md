# Directed search — Stage 6: batched search, saved progress, stops and repeat runs

Date: 2026-12-04. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 6.

## 1. What the user gets

**Before:** a search was one long model call. The app waited for one final JSON, so nothing was kept if the call failed, and only the model was asked to stop at the job limit.

**Now:** a search is a series of small **batches** in one Codex thread.

- **Saved after every batch.** Jobs, dropped candidates and the batch record are written before the next model call. An error, a stop or a closed app keeps everything earlier batches found.
- **The limit stops the run.** The count of accepted new jobs spans the whole run. At the limit, the app asks for no further batch.
- **A clear stop reason** on the last run:
  - the job limit is reached;
  - nothing more was found within the user's wishes and rules;
  - the batch limit of one run is used up;
  - stopped by the user;
  - the run took too long;
  - an error;
  - the app was closed during the run.
- **Partial runs.** A run that stops early after at least one saved batch says **Partial result** and shows what was saved. It is never shown as an empty failure.
- **Live progress** while running: `Batch 2/4 · new jobs 1/5 · candidates 9`, plus one line per event (plan, batch, candidates processed, new jobs accepted, stop). No percentage is shown: web research has no honest one.
- **Plan of this run** (collapsible, in the last-run summary). This is what the run intended:
  - the directions (or "chosen by the model");
  - the two discovery paths;
  - example queries;
  - the only real source (the web search of the Codex session);
  - the batch budget and the limit;
  - what earlier runs did, with their exhausted directions.

  It is not a second confirmation step.

- **Batches (n)** (collapsible). For each batch:
  - candidates, new and stored jobs;
  - every direction it searched, with its path (jobs → employers, or companies → roles), its outcome (gave results / nothing found / exhausted / did not fit) and the reason;
  - its queries and the employers it looked at;
  - what stayed unknown;
  - the next idea.
- **Updated jobs.** A job found again whose facts changed significantly is badged **updated** instead of **seen before**. A **Changed since last seen** list names each change, for example `title: Senior Frontend Engineer → Staff Frontend Engineer`. A job seen again with the same content is only **seen before**.
- **The search dialog, "Stored roles and history" block:**
  - each recent run shows what it searched (directions with outcomes, number of queries and employers);
  - when more than 150 roles are stored, the block says only the latest 150 are listed in the request.

## 2. How a run works

`SearchService.run` (`src/main/search/service.ts`):

1. **Start.** It validates and takes the confirmed snapshot (manual run) or the saved settings (scheduled run), as in Stage 5. A prompt longer than 150,000 characters is refused before anything is sent (`promptTooLong`), and nothing is cut silently.
2. **Record.** It records the run and its direction row (`search_directions`). The plan from `runPlan(params, maxBatches)` (`src/main/search/plan.ts`) goes into `search_directions.plan_json`. The plan is built by the app, without a model call.
3. **One session.** It opens one web-enabled Codex session for the whole run.
4. **The batch loop.** Before each batch it checks whether to stop:

   | Condition                                            | Stop reason |
   | ---------------------------------------------------- | ----------- |
   | Accepted new jobs ≥ limit                            | `limit`     |
   | Batch number > budget (default 4, `deps.maxBatches`) | `budget`    |
   | The last batch reported `moreToSearch: false`        | `exhausted` |

   Each batch:
   - starts a `research_steps` row (`stage = 'discovery'`, `status = 'running'`);
   - asks: batch 1 sends the confirmed prompt; later batches send `buildNextBatchPrompt` (places left, roles accepted so far, directions done, the model's next idea);
   - validates the answer. A failed answer gets one repair ask; a run gets at most 2 repairs. A failed call is not retried;
   - saves the batch atomically with `AppDb.saveBatch` (section 3).

5. **Stop on trouble.** Cancel, timeout or an error during a batch marks that batch `cancelled` or `failed` and ends the run. The run is `cancelled` or `failed`, with `stopReason` set and `partial = true` when an earlier batch was saved. Notes, queries and dropped candidates of the saved batches are kept on the run.

The existing timeout (30 minutes) covers the whole run, all batches together.

**App rules, unchanged and applied to every batch** (the `decide` callback):

- **Blacklist** from the snapshot: a ban lifted for this run is not re-applied from the database in later batches.
- **Company-country rule.**
- **Job limit.** New jobs beyond the places left go to Dropped jobs as `over_limit`. One overfull batch never grows the selection past the limit. Inside one model call the app cannot stop the model at the N-th find; the limit check after the answer is what guarantees the count.

**Duplicates** are still checked against the whole database, inside the batch transaction.

## 3. Storage

**Migration `20261204121054_batched_search`** (two `ALTER TABLE … ADD`, no data rewritten):

- `search_runs.stop_reason`: why the run stopped; null for older runs.
- `run_jobs.updates_json`: the significant changes of a job found again (default `[]`).

**Reused tables from Stage 1, filled for the first time:**

- `research_steps`: one row per batch. It holds:
  - the status;
  - the queries;
  - the source URLs (job and liveness evidence);
  - the stored jobs (`entities_json`: job id and new/seen);
  - `exhausted`;
  - in `result_json`: the batch report (directions, employers, unknowns, `moreToSearch`, `next`), its notes, counts, and the follow-up prompt that was sent.
- `search_directions.plan_json`: the plan (planned). The batches are what was done.

**`AppDb` additions:**

- `startBatch` and `failBatch`;
- `saveBatch(runId, stepId, { result, isDemo, decide, prompt })`. One transaction holds: the duplicate check, the job upserts, the dropped candidates, and the batch record. User ratings, notes, statuses and dates are never touched;
- `runBatches(runId)`;
- `setRunPlan`;
- `recordDirection` now returns the row id;
- `markInterruptedRuns` also marks running batches `failed` (`interrupted`) and sets the stop reason;
- `upsertJob`, `isStoredJob` and `recordDropped` accept an executor, so `saveBatch` can run them in its transaction. `upsertJob` also returns `updates`;
- within one run, a job keeps its first `change` (`new` stays `new` when a later batch finds it again).

**`RunSummary`** gains `stopReason`, `partial`, `plan` and `batches`. `RunJob` gains `updates`.

## 4. Answer format and prompts

**The answer schema.** `SearchResult` (`src/shared/search/result.ts`) gains a required `batch` object:

- `directions[]`: `text`, `path` (`jobs_to_employers` / `companies_to_roles`), `outcome` (`productive` / `nothing_found` / `exhausted` / `unsuitable`), `reason`;
- `employersReviewed[]`;
- `unknowns[]`;
- `moreToSearch`;
- `next`.

**The first prompt** keeps everything from Stage 5 and adds a "How this run works: batches" section:

- **Batch size:** about 8 web searches and at most 8 candidates checked per batch.
- **Both discovery paths.** Rated and known companies are examples, not the only circle. A path that does not fit is recorded with its reason instead of being forced.
- **Reporting:** the concrete directions searched, also in automatic mode.
- **Adjacent directions** are allowed only within the confirmed wishes, areas and rules. Geography is never widened and rules are never relaxed to fill the limit.

The Output section says the limit is for the whole run.

**Follow-up batches** get a short prompt in the same thread. It holds:

- the places left;
- the roles accepted so far (not to repeat);
- the directions done with their outcomes;
- the last suggested next step;
- the same rules about adjacent directions and batch size.

**History (memory for the next run).** `recentDirections` (the latest 5 runs) now carries `done` for each run:

- up to 6 directions with outcome and reason;
- up to 12 queries;
- up to 20 employers.

These are taken from the saved batches. In automatic mode these are the directions the model really chose. When history is switched on in the dialog, they are sent under "Recent runs". The prompt asks the model not to repeat exhausted directions or the same queries.

**Stored roles in the prompt.** Only the latest 150 are listed. The prompt says how many older ones are left out. The app's duplicate check still uses all of them.

**Significant update** (`src/main/search/updates.ts`, `jobUpdates`). It compares the stored finding with the new one on:

- title;
- posting status (liveness);
- locations;
- salary;
- tech stack;
- work authorization.

Order, letter case and fresh check dates are not changes.

**Demo adapter.** It now answers in two batches:

- batch 1 finds one job and has more to search;
- batch 2 finds the second job and reports its direction exhausted.

So `npm run dev:demo` shows the batched flow.

## 5. Verification

**`tests/batched-search.test.ts`, 14 tests** (fake adapter, temporary databases):

- **Limit 2.** A stored job found again and a rejected candidate do not count. Batch 2 returns three new jobs: one is accepted and two go to Dropped jobs as `over_limit`. No third batch is asked. Batch 2's prompt says "Places left: 1" and lists the accepted job.
- **A first batch that fills the limit** ends the run without a second call.
- **Batch 1 saved, batch 2 fails:**
  - the run is `failed`, `partial`, with stop reason `error`;
  - batch 1's jobs and queries stay;
  - a rated job keeps its stars and note;
  - a rerun marks everything `seen` and adds no rows.
- **Stop during batch 2:** `cancelled`, `partial`, batch statuses `done` / `cancelled`.
- **An answer that fails twice** (the repair also fails) ends the run; earlier batches stay.
- **Restart:** an unfinished run becomes `interrupted`, keeps its saved batch, and its running batch becomes `failed`.
- **Budget:** a model that always has more to search stops after `maxBatches` calls, with stop reason `budget`.
- **Exhausted:**
  - the run ends with that reason;
  - the next run's history and prompt carry the exhausted direction, the queries and the employers;
  - its plan names the earlier exhausted direction;
  - with history switched off, none of it is sent.
- **Snapshot kept across batches:** a ban lifted for the run lets a later batch's job through; the next run drops it again.
- **Plan sources:** the plan's only source is the web search; the paths and example queries come from the direction.
- **Updates:** the same content in another order or case is no update; location and salary changes are named; a run shows a title change of a job found again.
- **Compact context:** with 160 stored roles, only the latest 150 are listed, with "10 older stored roles are not listed". A prompt over the size limit is refused at preview, and nothing is sent.

**Changed tests:**

- two `upsertJob` expectations now include `updates` (one checks that a title and status change are named);
- the prompt test checks the new limit wording;
- the shared fixture gained a batch report.

**In the real app** (demo mode), `npm run ui:check-batches`, all checks pass:

- live progress while running;
- the exhausted stop reason;
- both batches' jobs;
- the batch lines with path and outcome;
- the plan;
- a second run whose plan names the first run's exhausted direction, with both jobs "seen before";
- Russian in a 900×640 window without sideways scroll.

`npm run ui:check-launch` and `npm run ui:check-readiness` still pass.

**Checks:** `format:check`, `typecheck`, `npm test` (371 passed) and `build` pass.

**Not checked:** a real search through Codex. The plan asks to compare a real batched run with the former single-call search on verification quality, explainability, latency and number of calls. That needs real calls on the user's plan and was not done. No numbers are recorded.

## 6. Open points

- **Effort per batch is asked, not enforced.** "About 8 web searches, at most 8 candidates" is an instruction. The app enforces the number of batches, the timeout and the job limit, not the steps inside one call.
- **Example queries are the app's,** built from the direction, areas, preferred roles and countries. The model picks its own; the real queries are in the batches.
- **Repeated batches use one thread.** A thread that grows over 4 batches costs more context per call than one long call. Whether this is cheaper or dearer in practice is part of the real-run comparison above.
- **No automatic resume.** An interrupted run is shown with its saved batches; the next run starts a new, history-aware search. The plan says exact resumption is not required.
- **Scheduled runs** use the same batched flow with the saved settings. Their own directed configuration is Stage 9.
