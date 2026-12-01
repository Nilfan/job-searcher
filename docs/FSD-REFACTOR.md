# Feature-Sliced Design refactoring — proposal

As of: 2026-12-01. Status: **renderer part done** on branch `refactor/fsd` (not committed). Part B (main process) not started.

## 0. What was done (and where it differs from the proposal below)

- Renderer moved to `app / pages / widgets / features / entities / shared`; every slice has an `index.ts`.
- Aliases `@/*` (renderer) and `@contract/*` (`src/shared`, folder not renamed) in `tsconfig.json`, `electron.vite.config.ts` and the new `vitest.config.ts`.
- **Shared state is a tiny store per entity** (`shared/lib/store.ts`, `useSyncExternalStore`), not React context. Each store loads data and subscribes to main-process events once, on first use. Every screen reads the same jobs, schedules, session, search run, profile and model settings, which removed:
  - the `jobsVersion` counter and the `onJobsChanged` callbacks;
  - the hand-merged job map in Search: the run's jobs are now joined with the jobs store (`withCurrentState`);
  - the 11 props of `SidebarAccount` and all state in `Shell` except the open section and the settings dialog;
  - the separate "next scheduled search" loading in Search (it is derived from the schedules store).
- The chat note after a model change comes from `useChatSettings().changes`, not a prop from `App`.
- `PromptDialog` lives in `entities/search-run` (it also shows the last run's prompt read-only); the confirm flow is `features/start-search`.
- Features report errors to the page through `onResult(error | null)`; pages own the error box.
- Import rules are checked by `tests/fsd-boundaries.test.ts`. `shared` counts as unsliced: its segments may import each other relatively.
- Checked: format, typecheck, 83 tests, build, and a scripted run of the demo window through every section (search with prompt confirmation, status change shown in Found jobs, applied date set automatically, restore of a dropped job, schedule add/edit/delete, settings language switch, account block collapse) with no console errors. Not checked: model picker and chat with a real ChatGPT sign-in.

---

Scope: the renderer (`src/renderer/src`, ~2,900 lines of React). FSD is a frontend methodology, so the Electron main process gets a lighter, separate cleanup (Part B), and the main ↔ renderer contract (`src/shared`) stays where it is.

---

## 1. What is wrong with the current layout

The renderer is split by _kind of file_ (`components/`, `sections/`, `lib/`), not by what the code is about. Concrete symptoms:

| #   | Problem                                                                                                                                                                                            | Where                                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | `Shell` owns auth, model catalog, chat settings, login URL and demo flag, and prop-drills 11 props into `SidebarAccount`                                                                           | `App.tsx:44-160`                                                                           |
| 2   | `window.api.onEvent(...)` + `offEvent` boilerplate is repeated 7 times                                                                                                                             | `App`, `Jobs`, `Search`, `Dropped`, `Schedule`, `Chat`, `UsageLimitsPanel`, `RunningBadge` |
| 3   | Job list is reloaded two ways at once: a `jobsVersion` counter passed down from `App` _and_ the `jobs_changed` event                                                                               | `App.tsx:56`, `JobsSection.tsx:16-23`                                                      |
| 4   | Job status changes are done separately in two sections (Search merges the returned list into a map by hand)                                                                                        | `JobsSection.tsx:33`, `SearchSection.tsx:99`                                               |
| 5   | One file holds two unrelated features: sign-in panel and model picker                                                                                                                              | `components/AuthPanel.tsx`                                                                 |
| 6   | Pure logic, a data hook and UI are mixed in one file (the pure part is unit-tested, so tests import a React component file)                                                                        | `components/UsageLimitsPanel.tsx`                                                          |
| 7   | `ScheduleSection` (311 lines) contains the schedule form, the list, and date helpers                                                                                                               | `sections/ScheduleSection.tsx`                                                             |
| 8   | `i18n.tsx` (664 lines) is one file with both dictionaries, the provider and error translation; every screen depends on it                                                                          | `i18n.tsx`                                                                                 |
| 9   | Deep relative imports into the contract (`'../../../shared/types'`) everywhere                                                                                                                     | all renderer files                                                                         |
| 10  | `components/` mixes reusable widgets (`JobsTable`), single-use feature UI (`PromptDialog`, `ResumeCard`) and app-level UI (`SettingsDialog`, `RunningBadge`), so nothing says what may import what | `components/`                                                                              |

None of this is broken today; it becomes expensive with the backlog in `PLAN.md` §2 (compensation estimates, buckets, change tracking, re-checks), which all add UI to the jobs area.

---

## 2. Target structure

```
src/renderer/src/
  app/                       # entry, providers, shell layout, navigation, global styles
    main.tsx
    App.tsx                  # I18nProvider + Shell only
    shell/Shell.tsx          # sidebar + content + section switching
    navigation.ts            # SECTIONS, SectionId
    styles.css

  pages/                     # one slice per menu item; composes widgets/features
    search/      ui/SearchPage.tsx            index.ts
    jobs/        ui/JobsPage.tsx              index.ts   # filters live here
    dropped/     ui/DroppedPage.tsx           index.ts
    schedule/    ui/SchedulePage.tsx          index.ts
    profile/     ui/ProfilePage.tsx           index.ts
    chat/        ui/ChatPage.tsx  model/useChat.ts  index.ts

  widgets/                   # self-contained blocks used by pages or the shell
    sidebar-account/   ui/SidebarAccount.tsx  # collapsible block: model + usage + sign-in
    jobs-table/        ui/JobsTable.tsx       # table + rows; slots for status/date editors
    running-badge/     ui/RunningBadge.tsx

  features/                  # one user action each
    auth/                    model/useAuth.ts  ui/AuthPanel.tsx      # sign in / cancel / sign out
    select-model/            ui/ModelPicker.tsx  model/useChatSettings.ts
    change-language/         ui/SettingsDialog.tsx
    start-search/            model/useSearchRun.ts  ui/PromptDialog.tsx  ui/StartSearchButton.tsx
    set-job-status/          ui/StatusSelect.tsx  ui/DateCell.tsx
    restore-dropped-job/     ui/RestoreButton.tsx
    edit-schedule/           ui/ScheduleForm.tsx
    edit-resume/             ui/ResumeCard.tsx
    edit-preferences/        ui/PreferencesForm.tsx

  entities/                  # domain objects: data hooks, pure rules, small read-only UI
    job/          model/useJobs.ts  model/status.ts  ui/JobDetails.tsx
    dropped-job/  model/useDroppedJobs.ts  ui/DroppedReason.tsx
    schedule/     model/useSchedules.ts  lib/describe.ts  ui/ScheduleRow.tsx
    search-run/   model/useRunningSearch.ts  model/useLastRun.ts
    usage-limits/ model/levels.ts (windowLevel, worstLevel)  model/useUsageLimits.ts  ui/UsageBars.tsx  ui/WarningIcon.tsx
    codex-model/  model/useModels.ts
    profile/      model/useProfile.ts

  shared/                    # no domain knowledge
    api/          api.ts (typed `window.api` access)  useAppEvent.ts
    i18n/         provider.tsx  translate.ts  errors.ts  locales/en.ts  locales/ru.ts
    lib/          format.ts  date.ts
    ui/           Dialog.tsx  Icon.tsx (settings gear, chevron, warning)
```

Each slice exposes a public `index.ts`; other slices import only from it (`@/entities/job`, never `@/entities/job/model/status`).

### Import rule

`app → pages → widgets → features → entities → shared`. A layer imports only from layers below it; slices on the same layer do not import each other. Everything may import the IPC contract (`@contract/*`, see §3).

### Where the current files go

| Now                                 | Goes to                                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `main.tsx`, `App.tsx`, `styles.css` | `app/` (Shell's state moves out, see items 1 and 3 below)                                                |
| `sections/*Section.tsx`             | `pages/*/ui/*Page.tsx`                                                                                   |
| `components/JobsTable.tsx`          | `widgets/jobs-table` + `features/set-job-status` (StatusSelect, DateCell) + `entities/job/ui/JobDetails` |
| `components/AuthPanel.tsx`          | split: `features/auth` (AuthPanel) and `features/select-model` (ModelPicker)                             |
| `components/SidebarAccount.tsx`     | `widgets/sidebar-account`                                                                                |
| `components/UsageLimitsPanel.tsx`   | `entities/usage-limits` (pure levels, hook, bars, icon)                                                  |
| `components/RunningBadge.tsx`       | `widgets/running-badge` (+ hook in `entities/search-run`)                                                |
| `components/PromptDialog.tsx`       | `features/start-search`                                                                                  |
| `components/ResumeCard.tsx`         | `features/edit-resume`                                                                                   |
| `components/SettingsDialog.tsx`     | `features/change-language`                                                                               |
| `i18n.tsx`                          | `shared/i18n/*` (dictionaries in `locales/en.ts`, `locales/ru.ts`)                                       |
| `lib/format.ts`                     | `shared/lib/format.ts`                                                                                   |

---

## 3. Changes that come with the move

1. **`useAppEvent(handler, deps)` in `shared/api`.** Replaces the 7 copies of `onEvent`/`offEvent`. One subscription helper, one place to fix leaks.
2. **Entity data hooks own their reload.** `useJobs()` loads the list, reloads on `jobs_changed` / `search_finished`, and exposes `setStatus` / `setDate`. Jobs page and Search page both use it, so the `jobsVersion` counter and the hand-merged map in `SearchSection` go away.
3. **Auth and model state leave `Shell`.** `useAuth()` (status, login URL, login/cancel/logout) and `useChatSettings()` + `useModels(signedIn)` replace the 9 `useState`s in `Shell`. `SidebarAccount` calls these hooks itself, so its 11 props drop to ~0. A small `AppInfoProvider` in `app/` holds `demoMode`.
4. **`JobsTable` gets slots, not behaviour.** The widget renders rows and takes `renderStatus(job)` / `renderDate(job, field)` from the page, so the table does not depend on a feature directly — or, simpler, the widget imports `features/set-job-status` (allowed: widgets sit above features). Recommendation: the simple import; slots only if a read-only table is ever needed.
5. **Path aliases.** `@/*` → `src/renderer/src/*`, `@contract/*` → `src/shared/*`, in `tsconfig.json` and `electron.vite.config.ts` (renderer `resolve.alias`). Kills `../../../`.
6. **Name clash.** FSD's `shared/` layer and the existing top-level `src/shared/` (the IPC contract) would both be called "shared". The alias `@contract` removes the ambiguity in imports without moving files. Renaming the folder to `src/contract/` is optional; it touches main, preload and tests.
7. **i18n.** Step one keeps a single `MessageKey` union but splits the file into provider / translate / error mapping / two locale files. Moving strings into each slice (`entities/job/i18n.ts` …) is possible later but costs typed-key plumbing; not worth it at this size.
8. **Tests.** `tests/statuses-i18n.test.ts` and the usage-limits test import renderer paths; they follow the moved files. Pure logic moved to `model/` files means tests no longer import `.tsx` component modules.

---

## 4. Order of work

Each step is one commit and must pass `npm run format:check && npm run typecheck && npm test && npm run build`, plus a look at the demo window (`npm run dev:demo`) for the screens it touched. No behaviour changes are mixed into moves.

| Step | What                                                                                          | Risk                        |
| ---- | --------------------------------------------------------------------------------------------- | --------------------------- |
| 1    | Aliases (`@/`, `@contract/`); create `shared/` (api + `useAppEvent`, i18n split, lib)         | low                         |
| 2    | `entities/`: usage-limits, job, dropped-job, schedule, search-run, codex-model, profile hooks | medium — data loading moves |
| 3    | `features/`: split AuthPanel, move dialogs/forms, extract ScheduleForm and StatusSelect       | low                         |
| 4    | `widgets/`: sidebar-account (drop props), jobs-table, running-badge                           | medium — Shell state moves  |
| 5    | `pages/` + `app/`; remove `jobsVersion`, `components/`, `sections/`                           | low                         |
| 6    | Enforce the import rule with a linter (optional, see below)                                   | low                         |

Rough size: 1–1.5 days. The diff is mostly moves; the real changes are steps 2 and 4.

**Enforcement (optional).** The project has no ESLint. Options: `steiger` (the official FSD linter, zero-config, one dev dependency) or a small Vitest test that greps imports and fails on an upward or cross-slice import. Recommendation: the Vitest check — no new tool, runs in `npm test`.

---

## 5. Part B — main process (not FSD, optional)

FSD layers do not fit an Electron main process, but the same "group by domain" idea helps two hot spots:

- **`main/index.ts` (352 lines, 33 `ipcMain.handle`s).** Move handlers into `main/ipc/{auth,profile,search,jobs,schedules,chat,settings}.ts`, each exporting `register(ctx)`. `index.ts` keeps only app lifecycle, window and tray.
- **`main/db.ts` (799 lines).** Split into `db/connection.ts`, `db/migrations.ts` (SCHEMA_V1…V6 + runner), and per-table repositories (`profile`, `runs`, `jobs`, `dropped`, `schedules`) behind the same `AppDb` facade, so callers and the 5 tests importing it do not change.
- Group the rest: `main/codex/` (auth, codex-cli, codex-chat, models, rate-limits), `main/search/` (already exists), `main/schedule/` (scheduler, schedule-rules).

---

## 6. Decisions needed

1. Renderer only, or also Part B?
2. Rename `src/shared` → `src/contract`, or keep the folder and use only the alias? (Proposal: alias only.)
3. Import-rule check: Vitest test, `steiger`, or none? (Proposal: Vitest test.)
