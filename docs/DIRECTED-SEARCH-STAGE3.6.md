# Directed search — Stage 3.6: basic company information

Date: 2026-12-01. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.6.

## 1. What the user gets

**Companies table:**

- a checkbox on every row, and a header checkbox that selects every company in the current filtered list;
- a "Selected: N" counter and **Clear selection**;
- a new **Completeness** column.

**Fill Basic Information** (RU: «Заполнить базовую информацию») appears at the top, to the right of the filters, only while at least one company is selected. There is no "full information" mode.

**Before anything runs,** a dialog shows:

- what the fill does: a short web lookup;
- that it uses the ChatGPT plan;
- which selected companies will be filled, and which fields each one is missing;
- which companies are skipped because they are already complete;
- the **model** and **reasoning** to use. The default is a light model from the catalog with its lowest reasoning, and the user can change both. The search model in settings is not changed.

When every selected company is complete, the dialog says so and the Start button is disabled. The model is not called.

**While it runs,** a progress card shows each company: waiting, looking up, filled, partly filled, skipped, needs clarification, not found, error, or cancelled. A Cancel button stops the run. At the end the card shows a summary. When anything was filled, it asks the user to build the company preferences by hand. The fill never starts a build.

**Completeness** is computed from the stored fields only. It never comes from the model, the rating, the blacklist or the outcome of the last fill:

| Status                                 | When                                                  |
| -------------------------------------- | ----------------------------------------------------- |
| Empty / Пусто                          | None of the five basic fields                         |
| Partial / Частично                     | Some of them; the tooltip names the missing ones      |
| Basic information / Базовая информация | Website, product, industry, product type, description |

The stack is shown on its own and does not count toward completeness.

**Company card:**

- website, product, industry, product type, the new **description** field, and the stack;
- numbered links to the sources of each field, or "entered by you";
- the list of sources with their dates;
- the outcome of the last fill, when it was not "filled". An ambiguous name shows the candidate companies and how to resolve it.

Tasks/interfaces and hiring geography are no longer shown. They are no longer sent to company preferences either. The stored values are kept.

**Edit basic information:** a form on the card for the five fields. Values the user types in are kept: a later fill only adds what is still empty. Entering the official website resolves an ambiguous name for the next fill. A website must start with http(s)://.

## 2. How it works

**Storage.** Migration `20261201193108_company_basic_info` adds two columns to `companies`:

- `description`;
- `basic_info_json` (`LastFill`): the outcome, date, message, candidates and model of the last fill.

`CompanyFacts` gains `fieldSources`, which records which URLs back which field, or `origin: "user"`. It defaults to `[]`, so older records still parse.

**Service** (`src/main/company-info/service.ts`):

- **Plan:** `plan(ids)` lists the targets and the skipped companies without a model call.
- **Run:** `fill(ids, { model, effort })` runs at most `FILL_CONCURRENCY = 2` companies at a time and at most 50 per run. Each company gets:
  - its own session with **web search on** (`web: 'live'`);
  - the chosen model and effort (`SessionOptions.model` / `effort`, applied together over the app's settings);
  - a 4-minute timeout;
  - one repair request at most.
- **Before each lookup** the card is read again. A company completed in the meantime is skipped.
- **Errors:** a usage limit or a sign-in error stops the run, and the companies not reached are marked cancelled. Cancelling saves nothing for the company in progress. Every company already saved stays saved.
- **State** is broadcast as `company_info_state`, so the progress survives page changes. IPC: `companyInfo:plan`, `companyInfo:fill`, `companyInfo:state`, `companyInfo:cancel`, `companies:setBasicInfo`. Main accepts only a model from the catalog and one of that model's efforts; anything else falls back to the app's setting.

**Prompt** (`src/main/company-info/prompt.ts`):

- look only at the official site (home, product, about) and at most one reliable extra source, about 3 searches and 5 pages;
- no jobs, salaries or hiring geography;
- identify the company first. An ambiguous name gets `ambiguous` with candidates; never pick one at random or merge two organisations;
- fill only what a page supports;
- the stack only when a source names it as used by the company's engineers, never inferred from the product type, the integrations, marketing pages or how the website is built;
- the known fields are sent as data, and the known website identifies the company.

**Validation** (`src/main/company-info/validate.ts`):

- the strict schema;
- http(s) URLs only;
- every filled field must be listed in some source's `usedFor`;
- every stack entry needs evidence with a quote;
- an ambiguous answer needs at least one candidate;
- for an ambiguous or unknown company, no facts are kept.

**Save** (`AppDb.applyCompanyBasicInfo`), in one transaction:

- only fields that are **still empty at save time** are filled, so a value the user typed during the lookup wins;
- stack entries with new names are added as confirmed, with their evidence;
- sources are added without duplicates;
- `fieldSources` is updated and the outcome is stored. "filled" means everything is now present; "partial" means something was added; "not_found" means nothing was added.

When a rated or noted company changes, the company feedback revision goes up, so its preference profile becomes outdated. `recordCompanyFillError` stores only the outcome: an error never empties a card.

**Preferences:** `CompanyInput` now carries `description`, and only stack entries confirmed by a source. A filled company is no longer name-only, so its rating becomes evidence at the next manual build.

**Demo mode:** a test adapter answers with clearly marked DEMO data under `demo.invalid`. Names containing "ambig" or "unknown" show the ambiguous and not-found paths.

## 3. Verification

**Tests:** `tests/company-info.test.ts` has 16 tests on the fake adapter, with no Codex calls. They cover:

- completeness;
- source and evidence checks, non-http URLs, and the ambiguous answer;
- only selected incomplete companies researched, with the chosen model and effort and `web: 'live'`;
- a complete selection skipped without a model call;
- an ambiguous name: nothing filled, candidates stored;
- a value typed during the lookup winning;
- no stack, and still "Basic information";
- an error on one company not affecting the others or the card;
- a usage limit stopping the run;
- cancel and busy;
- the profile becoming outdated only for rated companies, and the preference input no longer name-only;
- no duplicates on a repeated run;
- the manual edit and the URL check;
- the session model overriding the app's model and effort, with offline still winning;
- the demo answers passing validation.

**Project checks:** `npm test` (234 passed), `npm run typecheck`, `npm run format:check` and `npm run build` all pass. The renderer bundle has no zod.

**Real app, demo mode, throwaway data folder, driven over CDP:**

- Selected 5 companies with the header checkbox, and the dialog listed the missing fields of each.
- The run showed live progress, with two companies at a time.
- Result: 3 filled, 1 needs clarification with two candidates, 1 not found, and the Completeness column updated.
- A product typed by hand before the run was kept and marked "entered by you".
- In the edit form, `ftp://…` was refused. A valid website was saved, and the card became Partial.
- Checked in English and Russian.

**Not verified:**

- **A real Codex run with web search and a light model.** It uses the user's ChatGPT plan, so it waits for the user's go-ahead. These things are known only from the prompt and the fake adapter:
  - whether the real model keeps to the short lookup;
  - whether it reports ambiguous names;
  - whether it refrains from inferring the stack;
  - whether the light-model suggestion picks a sensible model from the real catalog.
- **Plan §7.1 (the shared indicator for Codex requests)** is not implemented. Progress is shown on the Companies page only.
