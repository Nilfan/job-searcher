# Directed search — Stage 3.8: configurable company exclusion countries

Date: 2026-12-02. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 3.8.

## 1. What the user gets

On **About me & resume → Hard rules**, a field replaces the Ukraine checkbox: **Exclude companies with confirmed origin, an office or an engineering center in these countries** (RU: «Исключать компании с подтверждённым происхождением, офисом или инженерным центром в странах»).

How the field works:

- Countries are typed separated by commas, as English or Russian names, common aliases (USA, США, UK, Белоруссия, Czech Republic…) or two-letter codes.
- A comma, Enter, or leaving the field turns recognized countries into tags, in the UI language. Each tag has a × to remove it, and Backspace in an empty field removes the last one. Repeats are dropped.
- **Ambiguous input** ("Korea", "Конго") is listed under the field, quoted, with the countries it can mean as buttons. Nothing is picked for the user.
- **Unknown input** ("Narnia", "Ukr") is listed the same way, with suggestions when some country name starts with or contains what was typed. Each listed problem can be dismissed.

A hint under the field explains the rule:

- one confirmed link is enough: origin, an office or an engineering center;
- a guess, an unavailable source or missing information does not exclude a company;
- neither do employees' nationality, the website's language or the product being available in the country;
- an empty list means the rule is off;
- ratings, notes and the blacklist are not changed.

**Results:**

- a job dropped by the rule appears in **Dropped jobs** with the reason "company linked to an excluded country". The details name the country and the kind of link;
- **job details** show "Links to excluded countries": per country, the result (link confirmed / no evidence found / could not verify), the confirmed kinds of link and the model's summary;
- after verifying a hand-added job, the notes say "Breaks your company-country rule: …" when it does. The job is kept: the user added it.

## 2. How it works

**Countries** (`src/shared/search/countries.ts`, shared by main and renderer):

- Codes are ISO 3166-1 alpha-2, plus XK.
- Names come from `Intl.DisplayNames` in English and Russian; "Myanmar (Burma)" also matches "Myanmar" and "Burma". On top of that there is an alias table, and a short table of ambiguous names.
- Matching ignores case, accents, ё/е and punctuation. An alias wins over a name that only contains it as a qualifier: "США" is the US, not "Внешние малые острова (США)".
- Functions: `parseCountries`, `matchCountry`, `normalizeCountryCodes`, `countryCode` and `countryName`.
- No country is fixed anywhere in the UI, the prompts or the checks.

**Setting:**

- `HardRules.excludeUkraineLinkedCompanies: boolean` is replaced by `excludedCompanyCountries: string[]` (codes). It lives in the profile's criteria JSON, apart from `Preferences.countries` (job geography), industries and soft preferences.
- `normalizeCriteria` keeps only known codes, in order and without repeats. If it meets the old boolean, it reads `true` as `["UA"]` and anything else as `[]`.
- New profiles (`DEFAULT_CRITERIA`) start with `[]`.

**Migration** `20261201234437_excluded_company_countries` (custom SQL):

- profile criteria: old checkbox on → `["UA"]`, off → `[]`; the old key is removed;
- `jobs.finding_json` and `dropped_jobs.finding_json`: `ukraineTies` becomes `countryTies: [{ country: "UA", result, links: [], summary, evidence }]`. The result, the summary and the evidence (URL, quote, checked date) are kept. The old check recorded no kind of link, so `links` is empty;
- the drop reason `ukraine_ties` → `company_country`, in `dropped_jobs.reason` and in `search_runs.rejected_json`;
- blacklist entries and their reasons are not touched;
- running it again changes nothing.

As a safety net, `StoredJobFinding` and `upgradeRejectedReason` read any old row the same way.

**Result schema** (`src/shared/search/result.ts`):

- `JobFinding.countryTies` has one entry per country of the rule, in its order, and is empty when the rule is off.
- Each entry has `country` (code), `result` (`confirmed` | `no_evidence_found` | `unverified`), `links` (`origin` | `office` | `engineering_center`), `summary` and `evidence` (URL, quote, `checkedAt`).
- The drop reason is `company_country`.

**Prompts** (search and single-job verify share `verificationSteps(now, countries)`):

- The hard rule names the countries as "Poland (PL)".
- One confirmed link of one kind is enough.
- A suspicion or a missing source is not a confirmation.
- Step 7 asks for public corporate sources only, one entry per country, links only with evidence, and no inference from nationality, names, site language or product availability.
- With no countries, the prompt has no country rule and asks for an empty list.

**App rule** (`src/main/search/country-rule.ts`, applied in `SearchService.run`):

- After the blacklist check, a job is dropped only for an entry that meets all of these:
  - its country maps to a code in the list (a name like "Poland" is matched too);
  - its result is `confirmed`;
  - it has at least one kind of link;
  - it has evidence.
- `unverified`, `no_evidence_found`, a confirmation without evidence, or a country outside the list never drop a job.
- The same path serves manual and scheduled runs.
- The rule changes no stars, notes or list status.

**Search preview:** the preview check now includes the saved search rules. Changing the countries (or any rule) makes a prepared prompt outdated (`E:promptExpired`).

**Company basic fill (Stage 3.6)** is unchanged: it does not check country links.

## 3. Verification

- **Tests:** `tests/company-countries.test.ts` has 12 tests:
  - English and Russian names, codes, aliases, repeats and empty input;
  - ambiguous and unknown input, with suggestions;
  - stored codes are cleaned;
  - the old checkbox on → `["UA"]` and off → `[]`; a new profile is empty;
  - the setting is stored apart from the job geography;
  - the migration on old rows: criteria, `jobs` finding and evidence, dropped reason, the blacklist untouched; running it twice is safe;
  - an old row the migration missed is still readable;
  - the prompt with and without countries, and no country in it when the rule is off;
  - drop only on a confirmed, evidenced link, in a manual and in a scheduled run (unverified, no evidence and another country are kept), with the company's rating and note untouched;
  - no countries → nothing dropped;
  - the preview expires after a change.

  `tests/search-contracts.test.ts` was updated for the new field.

- `npm test` (285 passed), `typecheck`, `format:check` and `build` pass.
- **Demo app** (Playwright, a demo database created before this stage):
  - the old checkbox migrated to a Ukraine tag on start;
  - "Польша, Korea, Germany, Narnia" gave the tags Poland and Germany, a choice between South and North Korea, and "Narnia is not a recognized country";
  - picking South Korea, removing Germany and saving kept Ukraine, Poland and South Korea after leaving and reopening the page.
  - Not checked: the Russian UI was not looked at.
- **Not checked with a real Codex call:** whether the model fills `countryTies` as asked.
