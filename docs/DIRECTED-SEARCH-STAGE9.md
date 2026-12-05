# Directed search — Stage 9: smaller search requests and the resume summary

Date: 2026-12-04. Companion to `docs/DIRECTED-SEARCH-PLAN.md`, Stage 9.

## 1. What the user gets

**About me & resume → Resume block → "Summary for the search"** (under the resume text):

- **Create summary / Update summary** opens a dialog. Nothing is sent before the user presses Start in it.
  - It says what the task is, that web search is off, and what is sent (the saved resume with its length; wishes and rules are not sent).
  - Model and reasoning effort: the dialog opens with the app's own model and effort, so the model never changes silently. A hint explains that a stronger model or a higher effort may keep more facts while staying compact. It says this is not guaranteed and uses more of the plan. A **Use <model> · <effort>** button picks the strongest catalog model (the first one that is not a mini/nano/lite model) with its highest effort. The user has to press it.
  - When a summary already exists, Start stays disabled until **Replace the current summary** is ticked. The warning says whether the summary has the user's edits and whether there are unsaved edits on the page.
  - While it runs: progress with seconds and **Stop**. Escape and the backdrop do not close the dialog.
  - A failure or Stop keeps the earlier summary and shows the error in the dialog. Success closes the dialog.
- After success, the summary is saved right away (like a resume upload) and shown in an editable text field. It also shows:
  - what the model says it left out on purpose;
  - numbers in the summary that the resume does not contain, for the user to check.
- Edits to the summary are part of the page draft and are saved by the page's one **Save** (plan 7.6). Saving an empty summary removes it.
- The block compares sizes: "Resume: N characters · summary: M characters (K% of the resume)". A tooltip says these are characters, not tokens.
- **Outdated:** when the resume text changes after the summary was made, a warning offers **Update summary** or **Keep as current**. Keep as current means "I checked it; it still fits". The summary is never rewritten on its own.
- Generation uses the saved resume. While the resume text has unsaved edits, the button is disabled with "Save your resume edits first".

**Search parameters → Resume block:**

- A radio group **Full resume / Resume summary**, with the character count of each and the summary's share of the full text. The default is always the full resume; the choice is not a saved setting.
- Without a saved summary, "Resume summary" is disabled. The dialog says "No summary saved yet." and offers **Create a summary in "About me & resume" →**. That link keeps the draft and focuses "Create summary". On return, the draft picks up the newly saved summary.
- Only the chosen text is shown for editing and sent.
  - With the summary chosen, the full resume stays required. It is not sent, and the block says so.
  - An empty summary blocks **Check parameters**. The full text is never put in its place.
  - An outdated summary shows a warning here too.
- Summary edits in the dialog are for this run only, unless the user saves the block. Saving the block saves the edited summary text but never the choice of variant.
- The brief names the variant and the exact length, e.g. "summary edited for this run (46 characters, the full resume is not sent)".
- The run record (Search logs) shows "resume summary (N characters)". Its list of changes includes "Resume summary instead of the full text" and, if edited, "Resume summary edited".

## 2. How it works

| Part               | Where                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage            | `profile.resume_summary_*` columns (migration `20261204162906_resume_summary`): text, source version, created/edited dates, model, effort                                                                                                                     |
| Link to the resume | `resumeVersion(text)` in `src/main/db/index.ts` (sha256 of the trimmed text). `stale` = the source version differs from the current resume. A hand edit keeps the source; "Keep as current" (`markSummaryCurrent`) moves it to the current resume             |
| Generation         | `src/main/resume-summary/` — `ResumeSummaryService` (gate kind `resume_summary`, offline session with the chosen model and effort, one repair, 8-minute timeout, saves only on success), `prompt.ts`, `validate.ts`, `demo.ts` (demo mode)                    |
| Answer check       | strict schema `{ summary, omitted }`; non-empty; at most 12,000 characters; for a resume of 2,000+ characters, the summary must be under 90% of its length; numbers missing from the resume are reported (`unmatchedNumbers`), not refused                    |
| Run parameters     | `LaunchResume.variant` and `.summary` in `src/shared/search/launch.ts`; `sentResumeText()` gives the text that is sent. Checks are in `normalizeLaunchParams` and `SearchService.checkParams` (`summaryEmpty`, `summaryTooLong`, `resumeEmpty` still applies) |
| Prompt             | `SearchRequest.resume.kind = 'summary'`. The resume section says it is a checked summary to be treated as the resume, and the "use only facts from the resume" rule stays. "Choose directions" uses the chosen text too                                       |
| History            | `RunLaunch.resumeVariant` and `resumeChars` (search_directions.brief_json); the stored prompt holds the exact text                                                                                                                                            |
| Clearing           | Clearing the resume (or all data) clears the summary too, and the confirmation lists it. It cannot be cleared while the summary is being made                                                                                                                 |
| IPC                | `profile:summarizeResume`, `profile:cancelSummary`, `profile:markSummaryCurrent`; `profile:save` accepts `resumeSummary`                                                                                                                                      |

The summary prompt was reworked in 9.3 (section 4). In 9.1 it asked to keep company names, titles and dates exactly; that no longer applies.

Job verification ("Verify vacancy") still uses the full saved resume. Its prompt is per job and not part of this change.

## 3. Where the search prompt's size goes (plan 9.2)

Measured with `npm run search:prompt-size`. The request is a made-up example of a realistic shape:

- a resume of 3,842 characters;
- 3 countries; 40 companies;
- 150 stored roles (the prompt's cap);
- 5 company and 4 job preferences; 3 interest areas;
- 5 earlier runs in the history, at the history caps (12 queries, 20 employers each);
- automatic direction.

No model was called. The numbers are characters, not tokens.

| Section of the first batch prompt  |  Chars | Share |
| ---------------------------------- | -----: | ----: |
| Roles already stored (not new)     | 26,089 |   48% |
| Recent runs (history)              |  8,574 |   16% |
| Candidate resume                   |  4,075 |    8% |
| Company list                       |  3,186 |    6% |
| Verification steps                 |  2,305 |    4% |
| Batches                            |  1,942 |    4% |
| Hard rules                         |  1,492 |    3% |
| Assessment                         |  1,240 |    2% |
| Preferences and areas (3 sections) |  2,747 |    5% |
| Everything else                    |  2,399 |    4% |
| **Total**                          | 54,049 |  100% |

Other measurements:

- The JSON data blocks are pretty-printed: 38,691 characters, 30,884 when compact. That is 7,807 characters (14% of the prompt) of indentation and line breaks.
- The output schema is sent with every ask: 9,125 characters.
- The prompt of each later batch is small (about 1,200 characters). But all batches run in one thread, so the first prompt stays in the context of every later ask. With up to 4 batches, savings in the first prompt count up to four times. That holds unless the provider's input caching makes repeated input cheap; this was not measured.
- Resume summary: in this example, a summary at 25% of the resume (961 characters) cuts the first prompt from 54,049 to 51,168 characters (−5%). The saving grows with the resume: a 15,000-character resume cut to 2,500 characters would save about 12,500 characters per first prompt. With a large stored-role list and history, the resume is not the main cost.

### Proposals (not implemented; each needs a decision)

1. **Stored roles as compact lines.** Today each role is a pretty-printed object with company, title, URL and ATS ID. The app already de-duplicates locally across the whole database by URL and ATS ID (Stage 6). The model only needs enough to avoid reporting a re-post as new, so one line per role, "Company — Title", would do; the full URL and ATS ID could be dropped. Estimate: in the example, 150 lines like "- Example Company 12 — Senior Frontend Engineer" take 7,163 characters instead of 26,089. That saves 18,926 characters: 73% of the section and 35% of the prompt. Risk: the model loses the exact URL to cite in an `already_seen` rejection. The app still catches exact duplicates itself.
2. **Compact JSON in data blocks** (no indentation): −14% with no loss of information. Lowest risk.
3. **History.** Send fewer queries per earlier run (e.g. 5 instead of 12). Merge employers across runs into one de-duplicated list. Send directions with their outcome only. Estimate: about half of the 16% section.
4. **Company list.** Send status groups as lines ("rejected: A, B; excluded: C; applied: D; known: …") instead of one object per company. The meaning of each status is already explained under the list.
5. **Output schema.** Shortening the field descriptions in `searchResultJsonSchema()` would cut what every ask carries. It must keep every field and rule the app validates.
6. **Resume summary.** Done in this stage. It is the user's choice per run, and the full resume stays the default.

Must not be cut, whatever the saving:

- the hard rules and country rules;
- the blacklist and company statuses;
- the safety section;
- the verification and evidence rules;
- the user's switched-on preferences, areas and direction;
- the fact rules about the resume.

Nothing is cut silently: the prompt-size limit (`MAX_PROMPT_CHARS`) still refuses an oversized prompt before it is sent.

## 4. Plan 9.3: a summary of facts, and importing roles and stack

### Summary as grouped facts

The prompt (`src/main/resume-summary/prompt.ts`) now asks for short factual points under these headings, in this order, written in the resume's language:

1. Roles and specialization
2. Industries and product areas
3. Technologies
4. Practical work and engineering skills
5. Other facts that matter for matching (education, languages, location or work permits)

It asks the model to:

- write no introduction or "Summary"/"Profile" paragraph and no first-person narrative;
- state each fact once, merging repeats across jobs;
- keep "what was done → with which technologies" (e.g. "Set up and integrated Nx monorepos") instead of a bare keyword list;
- leave out employment dates, durations and the job-by-job chronology;
- leave out employer and project names unless they add context that the industry or product type cannot;
- leave out praise, generic phrases, contacts, hobbies, and wishes about the next job;
- keep a confirmed level of responsibility and concrete results;
- rephrase and merge freely while keeping the meaning and the exact technical names;
- add nothing, compute no years of experience, and not overstate depth.

The app checks two format rules itself (`formatIssues` in `validate.ts`):

- **Years in the text.** Four-digit years (19xx/20xx) count as employment dates. A version such as "ES2015" or "Node.js 20" does not.
- **An introductory first line.** A first line starting with Summary, Profile, About me or the Russian equivalents.

If either is found, the model is asked once to fix it. If the fix fails or is invalid, the first answer is kept and the card says what to remove by hand.

The dialog and the card texts now describe the summary as "a compact set of facts … without dates and repetition".

### Import roles and stack

There is an **Import roles and stack** button in the resume block. It is disabled until a resume is saved, and while the resume text has unsaved edits.

**Reading the resume.** The button opens a dialog and reads the saved original resume. It never reads the summary, so a gap in the summary cannot become the only basis of a rule.

- `src/main/resume-roles/`, gate kind `resume_roles`.
- The app's model, with web search off; one repair; no persistence.

The model returns:

- **Roles:** up to 10 roles the candidate held.
- **Technologies:** up to 30, each with `core` = part of the main production work.

Every item has a verbatim quote. Items whose quote is not in the resume are dropped and counted, and repeats are merged.

**Reviewing.** The dialog shows two groups: **Will be added to Target roles** and **Will be added to the stack**.

- Each item has a checkbox, an editable text field and its quote from the resume.
- Items already in the draft rules are marked "already in the rules" and cannot be added again.
- Roles start ticked. Technologies start ticked only when `core`; the rest start unticked.
- A warning says that experience is not a wish: these become rules of future searches.
- Under the stack group, the dialog explains the existing rule. If the rule is empty, any technology added creates the requirement "at least one of these in the main stack". If it is already set, more technologies make it accept more jobs, never all of them at once.

**Confirming.** **Add selected (N)** adds the picked items to the page draft (`addRuleItems`).

- Existing lines are kept, and duplicates are skipped (case, spacing and edge punctuation are ignored).
- The "Role search rules" block opens, and the save bar says "Not saved yet: press Save".
- Cancel, Escape, Stop or an error change nothing; an error offers Try again.
- An empty result says nothing was found.

## 5. Checks run

- `tests/resume-summary.test.ts`, 21 tests:
  - storage, versions and outdating; hand edits; removal; limits; clearing together with the resume;
  - generation offline with the chosen model and effort, sending only the resume;
  - no resume → no call;
  - failed answer, repair, cancel and timeout keep the earlier summary;
  - a resume changed during generation leaves the new summary outdated;
  - the unmatched-number check;
  - the variant in the dialog: the default, only the chosen text in the prompt, brief and run record, an empty summary refused, the full resume still required, no summary → cannot be chosen, the block save, "Choose directions".
- Plan 9.3:
  - `tests/resume-summary.test.ts` now has 23 tests. New ones cover the grouped-facts prompt and the format check (years, intro section, versions such as ES2015 allowed). They also cover one fix for dates left in, and keeping the first answer when the fix fails.
  - `tests/role-import.test.ts`, 7 tests:
    - reads the original resume, not the summary, offline, and saves nothing;
    - drops ungrounded items and merges repeats;
    - one repair; no resume → no call; cancel;
    - prompt rules and the demo answer;
    - the merge into the draft keeps existing values, skips duplicates and leaves other rules alone.
- `npm run format:check`, `npm run typecheck`, `npm test` (34 files, 445 tests), `npm run build`: passed.
- `npm run ui:check-role-import` (new, demo mode), all checks passed. Covered:
  - the two groups and the explanations; main-stack items ticked and the others not; an existing role marked;
  - Cancel and Escape change nothing; editing and unticking; the apply count;
  - no duplicates; the draft is filled and not saved; the role rules open;
  - a repeated import marks the added item; Save;
  - Russian in a compact window.

  `ui:check-summary` and `ui:check-profile` still pass. Screenshots: `out/ui-check-role-import/`.

- `npm run ui:check-summary` (new) in the built app, demo mode: all checks passed. Covered:
  - the disabled variant and the link from the search dialog;
  - the generation dialog, progress, save, edit, and confirming a replacement;
  - outdating and Keep as current;
  - the radio group, the summary-only text, the empty-summary block;
  - the brief and the run record;
  - Russian in a compact window without sideways scroll.

  Screenshots: `out/ui-check-summary/`.

## 6. Not verified

- A real summary from Codex: no real model call was made, so the quality of the condensing and how well facts are kept are unchecked.
- The 9.3 quality check on real CVs has not been done. Still to check:
  - no Summary, dates, repetition or empty phrases;
  - kept industries, technologies and practical work (Nx, SVG, observability, experiments where present);
  - no invented or overgeneralized competences;
  - usefulness compared with the 9.1 summary.

  Only fake-adapter answers were used.

- Real role and stack extraction by Codex.
- A real search with the summary, and a comparison of quality and plan usage against the full resume.
- Token counts and cost. Only characters were measured.
