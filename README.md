# Job Searcher

**English** · [Русский](README.ru.md)

Find relevant jobs, understand why they fit, and keep your search in one place. Job Searcher is a local desktop app that researches vacancies with **your ChatGPT or Claude subscription**, checks employer sources, and saves the results with evidence.

Your resume describes what you can do. Your rules define what is acceptable. Your ratings and notes help build preferences for what you actually want to do next.

- Search from your resume, work countries, role rules and interests.
- Review country eligibility, responsibilities, stack, salary, work authorization and gaps in your experience.
- Track applications and rate jobs and companies independently.
- Build preference cards from your feedback, then choose which ones influence future searches.
- Inspect the request before sending it. Stop a search and keep results already saved.

The app does not apply to jobs or contact employers. AI actions use your selected account's allowance; no separate model API key is required. Saved records stay on your computer, while the context needed for an AI action is sent to its selected provider.

![Search results in demo mode](Manuals/images/search-results.png)

_Screenshots use fictional demo data. They illustrate the interface, not real vacancies or model quality._

## Simple setup — no programming experience needed

You only need to do the installation once. You do not need Git, a code editor or an API key. Have an internet connection and a ChatGPT subscription with Codex access, or a Claude subscription with Claude Code access.

**Windows note:** the steps below explain how to launch the project, but this app has only been exercised on macOS. Windows operation and Claude Code detection are still unverified; see [AI account setup](Manuals/01-ai-accounts.md).

### 1. Install Node.js

Open [nodejs.org/download](https://nodejs.org/en/download), choose the version marked **LTS**, and download the **installer** for your computer: `.pkg` for Mac or `.msi` for Windows. Open it and follow the installation steps, keeping the default options. Node.js includes npm, which the next steps use.

Close and reopen any terminal windows after installation.

### 2. Download Job Searcher

Open [this project's GitHub page](https://github.com/Nilfan/job-searcher), click the green **Code** button, then **Download ZIP**. Extract the ZIP: double-click it on Mac, or right-click → **Extract All** on Windows. Open the extracted folder; it should contain a file named **package.json**. Keep this folder for future launches. [GitHub's download instructions](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives).

### 3. Open a terminal in that folder

A terminal is a window where you paste commands and press Enter.

- **Windows:** open the extracted project folder in File Explorer. Click its address bar, type `cmd`, and press **Enter**. A Command Prompt window opens in that folder.
- **Mac:** open **Terminal** using Spotlight (**⌘ Space**, type “Terminal”, press Enter). Type `cd` followed by a space, **without pressing Enter yet**. Drag the extracted project folder from Finder into the Terminal window, then press **Enter**.

### 4. Install and open the app

Paste this command into the terminal and press Enter:

```sh
npm install
```

Wait until it finishes and the terminal lets you type again. The first installation downloads the app's dependencies, including Electron, and can take a few minutes.

Then paste this command and press Enter:

```sh
npm run dev
```

**A Job Searcher window should open.** Leave the terminal open while using it.

### 5. Connect an account and add your resume

In the bottom-left account panel, choose **ChatGPT → Sign in with ChatGPT**, then complete the browser sign-in. No separate Codex installation is needed.

For Claude, install and sign in to **Claude Code** first, then choose **Claude → Check** in Job Searcher. Follow [the Claude setup guide](Manuals/01-ai-accounts.md#claude-install-sign-in-check) if you have not installed it yet.

Open **About me & resume**, add your resume and work countries, and press **Save**. Then follow [Your first useful search](#your-first-useful-search).

### Open it again tomorrow

Repeat **step 3** using the same project folder, then run only:

```sh
npm run dev
```

You do not need to download the project or run `npm install` again for a normal launch. Your saved profile and results remain on your computer. To stop completely, choose **Quit** in the app's tray/menu-bar menu, then press **Ctrl+C** in the terminal.

### If you get stuck

| What happened                                        | What to try                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `node` or `npm` is not found / not recognized        | Install Node.js, then close and reopen the terminal                                              |
| An error mentions missing `package.json` or `ENOENT` | The terminal is in the wrong folder. Repeat step 3 using the folder that contains `package.json` |
| PowerShell says scripts are disabled                 | Use **Command Prompt** as described in the Windows instructions above                            |
| Installation failed while downloading Electron       | Check your internet connection and run `npm install` again in the same folder                    |
| The app opens but cannot search                      | Connect an AI account, save a resume and select at least one work country                        |

If it still fails, copy the error text when asking for help; do not include passwords or tokens.

## Other run options

The project currently runs from source. macOS has been exercised locally; Windows support, including Claude executable discovery, still needs validation. No packaged installer is provided by these instructions.

Use Node.js **22.13+** (the app uses `node:sqlite`; local development has used Node 25) and npm, plus an account with access to Codex or Claude Code.

```bash
npm install
npm run dev
```

For a separate demo database and simulated AI responses:

```bash
npm run dev:demo
```

To build and run the production bundle locally:

```bash
npm run build
npm start
```

### Connect ChatGPT

1. Expand the account panel at the bottom of the sidebar and select **ChatGPT**.
2. Click **Sign in with ChatGPT** and complete OpenAI's browser sign-in.
3. Return to the app, check the connected state, and choose a model and reasoning level.
4. Open **Chat (test)** and send a short message to verify an actual response. This consumes plan usage.

The official Codex CLI is bundled with the project: **you do not need to install Codex separately**. Job Searcher uses its own sign-in, so signing in to Codex elsewhere does not connect this app.

### Connect Claude

1. Install **Claude Code on your computer**, using Anthropic's [macOS or Windows setup instructions](https://code.claude.com/docs/en/setup). The standalone CLI is the most direct setup for this integration.
2. Sign in to Claude Code with your **Claude subscription account**, rather than API/Console billing. You can run `claude auth login` in a terminal.
3. In Job Searcher, select **Claude** in the sidebar account panel and click **Check**. It checks the installed executable and existing sign-in without asking a model.
4. If the executable is found but you are signed out, **Sign in** opens Claude's own browser flow. After signing in, click **Check** again.
5. Open **Chat (test)**, confirm **Account: Claude**, and send a short message. This verifies inference and consumes subscription usage.

**Why install Claude Code?** Job Searcher runs Anthropic's official local executable to use your subscription. It does not embed the Claude website or collect your session tokens. An ordinary browser login alone does not provide the executable the app needs. If you use the Claude desktop app, its Code component and sign-in must also be discoverable; **Check** tells you whether they are.

Both accounts can stay connected. The sidebar sets the default provider; task dialogs can override it for one operation. Switching providers does not send a request or move an operation already in progress.

See [AI accounts and troubleshooting](Manuals/01-ai-accounts.md) for installation details, Windows limitations, disconnect behavior and usage indicators. The Claude integration is implemented, but product-distribution permission remains an open item in [the provider research](docs/AI-PROVIDERS.md).

## Your first useful search

1. Open **About me & resume**, upload or paste a resume, select work countries, and save.
2. Add role rules and a few interest areas. Start with the conditions that matter; leave optional fields empty.
3. Open **Search → Start search**. Review the account, resume variant, preferences and direction.
4. Click **Check parameters**, inspect the brief and prompt, then confirm **Start search**.
5. Review the results in **Jobs**. Add stars and a short reason, then build **Jobs → Preferences**.
6. In **Companies**, fill basic information and rate employers, then build **Companies → Preferences**. Include the cards you agree with in the next search.

A small, verified result set is preferable to filling a quota with weak matches. Fewer results, including zero, are valid outcomes.

## Manuals

Each guide explains the purpose of the controls, with examples and demo screenshots.

| Guide                                                 | What you will learn                                                                 |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [AI accounts](Manuals/01-ai-accounts.md)              | Connect ChatGPT and Claude; check access, models and limits                         |
| [About me & resume](Manuals/02-profile-and-resume.md) | Resume, summary, countries, salary, role rules and interest areas                   |
| [Searching](Manuals/03-search.md)                     | Prepare a run, choose its direction, confirm the prompt and read the outcome        |
| [Jobs](Manuals/04-jobs.md)                            | Interest stars, application statuses, validity, salary checks and job preferences   |
| [Companies](Manuals/05-companies.md)                  | Add employers, fill facts, rate products, manage exclusions and company preferences |

## Data and app behavior

The **gear** next to the app name opens Settings: interface language (English/Russian), theme and data-clearing controls. Your resume and search rules belong in **About me & resume**. Changing the interface language also sets the default language for generated result text; a search can choose its result language separately.

The app stores its SQLite database, settings and imported resume files under Electron's application-data directory. On macOS the normal location is `~/Library/Application Support/job-searcher/`; on Windows it is normally `%APPDATA%/job-searcher/`. Demo mode uses a separate `job-searcher-demo` directory. Back up your data folder before moving or replacing it.

Closing the window hides it to the tray/menu bar; use **Quit** to stop the app. **Schedule is currently disabled in the menu** while directed-search scheduling is being revised. Existing saved schedules can still run while the app is open; closing the window does not disable them.

AI searches may fail to read an ATS page, reach plan limits or leave facts unknown. Check source links and dates before relying on a vacancy. A blocked page is not proof that the job has closed.

## Development

```bash
npm run typecheck
npm test
npm run format:check
npm run search:prompt-size   # synthetic prompt measurements; no model call
```

Generate the manual screenshots in an isolated demo instance:

```bash
npm run build
npx tsx scripts/manual-shots.ts
```

Electron main handles provider adapters, research, validation and SQLite. The React renderer uses typed preload/IPC APIs. Search results are checked against schemas and application rules before storage. Preference building and resume analysis use saved data with web tools disabled.

Implementation status: [Directed Search Plan](docs/DIRECTED-SEARCH-PLAN.md). Storage: [Database](docs/DATABASE.md). Research: [AI providers](docs/AI-PROVIDERS.md), [RAG](docs/AI-RAG-RESEARCH.md). The older [PLAN.md](docs/PLAN.md) is historical.
