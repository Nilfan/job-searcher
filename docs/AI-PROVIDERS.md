# AI providers — plan 8.2: Claude Pro subscription research

Rechecked: 2026-12-05. Supersedes the blanket conclusion recorded on 2026-12-04. Research only; no installation, login, inference request or application implementation was performed.

## Answer for this application

**Technical subscription access: yes, explicitly documented. Unconditional permission to ship the requested third-party login and automatic provider adapter: not confirmed; the SDK documentation explicitly requires prior approval.** These are separate findings. It would be inaccurate to say either “a subscription cannot work” or “any third-party app is allowed to use it.”

The requested experience is an Electron app where a Pro subscriber connects once, then runs searches, analysis and scheduled jobs through our UI. A user-operated Claude Code session or a Claude-side MCP connector is a different experience. Those alternatives must not silently replace plan 8.2.

## Official evidence and the unresolved conflict

1. **Subscription billing works.** Anthropic's [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), dated October 30, 2026, says the June billing change was paused. It explicitly names Agent SDK, `claude -p` and third-party app usage as drawing from subscription limits. The October update says this remains true when signed in with a Claude plan. This is affirmative evidence, missing from the previous investigation. Monthly API credits described there apply to Max, Ultra and Team through a linked Console/API key; they are a separate mechanism and do not establish a Pro API allowance.
2. **Pro includes Claude Code.** [Use Claude Code with your Pro, Max, or Ultra plan](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan) describes subscription login, shared usage limits and the risk of selecting API billing through `ANTHROPIC_API_KEY`. Pro has five-hour and weekly limits, rather than a guaranteed fixed number of tokens. Exhaustion can be handled by waiting; buying extra usage is optional.
3. **Product permission remains restricted.** [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) and [quickstart](https://code.claude.com/docs/en/agent-sdk/quickstart) still require prior approval for third-party subscription login or subscription limits. Short exact excerpt from the overview: “Unless previously approved”. The quickstart otherwise instructs developers to use API keys or cloud providers. This is not evidence that subscription authentication is technically impossible.
4. **There is an explicit native-binary exception.** [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) permits end users to sign into unmodified Claude Code on third-party platforms. Its conditions include Commercial Terms, unchanged authentication methods and direct user billing. The same page prohibits third-party apps from offering their own Claude.ai login, routing user subscription requests, or handling Claude session credentials. Our inference: hosting the user's native session is distinguishable from an application-controlled provider adapter; the text does not settle every SDK wrapper.
5. **The boundary has been raised, without a published resolution.** [Issue #512 in Anthropic's TypeScript SDK repository](https://github.com/anthropics/claude-agent-sdk-typescript/issues/512), opened October 19, 2026, asks about this exact combination: SDK, unmodified executable and native sign-in. At inspection it was open, with no visible maintainer answer. The issue author's architecture is evidence of the question, not Anthropic approval.

A billing article does not explicitly revoke a product-authentication restriction. Conversely, the SDK restriction does not negate the billing article. Therefore there is no honest unconditional yes/no covering both technical operation and product authorization. For the exact 8.2 requirement, **do not mark the integration approved or implemented** until Anthropic clarifies or approves this architecture.

## Options examined

| Route                                                 | Subscription access / finding                                        | Fit for plan 8.2                                                 |
| ----------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Official Claude Code, operated by the user            | Pro subscription login documented                                    | Works as a native session; changes the UX                        |
| Official `claude -p` subprocess                       | Subscription billing documented in Help Center                       | Technical candidate; product permission unresolved               |
| Official Agent SDK with original Claude Code binary   | Subscription billing documented; executable override supported       | Technical candidate; prior-approval restriction remains          |
| Own OAuth client, copied tokens, unofficial API proxy | No supported product authorization established                       | Do not implement as the solution                                 |
| Browser/session-cookie automation                     | Consumer Terms restrict automated access without explicit permission | Not a supported substitute                                       |
| Claude API, Console, Bedrock, Google Cloud, Foundry   | Separate API/provider billing                                        | Conflicts with section 1; does not meet the Pro-only requirement |
| Our app exposed as MCP tools to Claude                | Official extension direction                                         | User works in Claude; no app-side model-provider login           |
| Written Anthropic approval                            | SDK documentation explicitly provides for prior approval             | Can reopen the original implementation scope                     |

The automation restriction is in [Consumer Terms, section 3](https://www.anthropic.com/legal/consumer-terms). It must not be interpreted as forbidding explicitly documented Claude Code automation.

## Step-by-step technical verification with a Pro account

This is a **proposed manual verification**, not a completed test and not blanket permission to ship an SDK product. Run in an empty scratch directory, outside this repository, so project configuration cannot affect the result.

1. Install the official, unchanged Claude Code using the [official setup instructions](https://code.claude.com/docs/en/setup) for the user's OS. Record `claude --version`.
2. Ensure this shell has no API/provider override, injected OAuth token or API-key helper configured. Inspect configuration locally without printing secrets. In particular, do not pass `ANTHROPIC_API_KEY` or select Console billing. Do not change the user's global configuration as part of this check.
3. Run `claude auth login`; select the Claude subscription account in Anthropic's browser flow. If directed to `/login`, use it in the interactive `claude` session. Use the user's own Pro account. [Authentication](https://code.claude.com/docs/en/authentication) documents this flow.
4. Run `claude auth status`. Confirm the subscription authentication method (`claude.ai`) rather than an API key or cloud provider. The command produces JSON by default; `--text` is the readable variant. Do not use an invented `--json` flag. [CLI reference](https://code.claude.com/docs/en/cli-reference).
5. Record subscription usage with `/usage` in interactive Claude Code. Run a minimal non-interactive check:

   ```sh
   claude -p 'Reply with exactly OK. Do not use tools.' --tools '' --disallowedTools 'mcp__*' --output-format json
   ```

   Do **not** add `--bare`: that mode skips subscription OAuth/keychain authentication and requires API credentials. The CLI documents non-interactive execution and JSON output in [Run Claude Code programmatically](https://code.claude.com/docs/en/headless).

6. Confirm a successful result, check `/usage` again and confirm the billing source. A small usage-bar change may not be visible immediately; lack of a visible change does not prove a different billing source. `total_cost_usd` is an estimate, not proof of an API charge. Do not enable extra usage or fall back to an API key on failure. [Cost tracking](https://code.claude.com/docs/en/costs).
7. Record OS, CLI version, plan, authentication method, result and any limit error, with no credentials. The account and its current quota determine whether the actual call succeeds.

This demonstrates subscription operation of the official CLI. It does not prove web research quality, offline isolation, packaging, scheduled operation or permission to redistribute the app adapter.

## Result of the technical check (2026-12-05)

Run by the agent on the user's Mac (macOS, Apple Silicon), on the user's explicit request, with their existing sign-in. No new sign-in was made, and no credentials were read, printed or stored. Tool: `npm run claude:check` (code in `src/main/claude-code/cli.ts`; tests in `tests/claude-cli.test.ts`, using a fake executable).

| Step                    | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Find the CLI         | `claude` is **not on PATH** and not in the standalone or Homebrew places. Two official copies were found (the newest is used): the Claude desktop app's own copy, `~/Library/Application Support/Claude/claude-code/2.1.334/<build>/claude.app/Contents/MacOS/claude`, version **2.1.334**; and the VS Code extension's copy, `~/.vscode/extensions/anthropic.claude-code-2.1.331-darwin-arm64/resources/native-binary/claude`, version **2.1.331**. The desktop app's path contains a version and a build hash, so it changes with updates and the app must search for it. |
| 2. Overrides            | No `ANTHROPIC_*` or `CLAUDE_CODE_USE_*` variables set. The module removes them for every run anyway, so an API key or cloud provider cannot replace the subscription.                                                                                                                                                                                                                                                                                                                                                                                                       |
| 4. `claude auth status` | `loggedIn: true`, `authMethod: "claude.ai"`, `apiProvider: "firstParty"`, `subscriptionType: "pro"`. Both copies see the same sign-in. Email, organization and token fields exist in the output and are dropped by the module.                                                                                                                                                                                                                                                                                                                                              |
| 5. Minimal call         | `claude -p 'Reply with exactly OK. Do not use tools.' --tools '' --disallowedTools 'mcp__*' --strict-mcp-config --no-session-persistence --output-format json` in an empty temporary folder, without `--bare`. Exit code 0, `subtype: "success"`, `is_error: false`, answer exactly **`OK`**, 1 turn, `duration_ms` 1,792, usage 2 input / 4 output tokens (plus cached context). `total_cost_usd` 0.0224 — the CLI's estimate, not proof of an API charge.                                                                                                                 |
| Billing source          | No API key or cloud provider was present or passed, and the sign-in is `claude.ai` / Pro, so the call ran on the subscription. `/usage` was not looked at: it is interactive. Extra usage was not enabled.                                                                                                                                                                                                                                                                                                                                                                  |
| Problem found           | The CLI warned "no stdin data received in 3s" and waited for it. Fixed by closing the child's stdin right after spawning; the fix is not re-checked with a second real call.                                                                                                                                                                                                                                                                                                                                                                                                |

Also confirmed from `claude --help` (no request): `--json-schema` (structured output), `--model`, `--tools`, `--strict-mcp-config` and `--no-session-persistence` exist in 2.1.334. A future adapter could therefore get JSON in the app's own schemas.

**Not checked:**

- the call from inside the running Electron app (the module is plain Node and finds the CLI without PATH, which is what a GUI app lacks);
- web search through the CLI;
- that the offline flags really block every tool under a hostile prompt;
- timeouts and cancel on a long request;
- limit errors;
- Windows.

**What this does not change:** it shows that the official CLI works on the subscription. It is not permission to ship the integration in this app. The questions in "Official evidence and the unresolved conflict" stay open.

## Test chat through Claude (built 2026-12-05)

The test chat can now use Claude. Every other AI feature still uses ChatGPT. Nothing below has been checked with a real Claude answer inside the app: the in-app check (`npm run ui:check-claude`) uses a fake CLI.

**Switching accounts.** The bottom of the menu has a switch, "AI account for the test chat: ChatGPT | Claude". Below it, only the chosen account's part is shown: its model and reasoning level, its plan usage, and its sign-in. Switching sends nothing and needs no new sign-in. The choice is saved in `settings.json` as `provider`; an older settings file means ChatGPT. Claude's model and effort are saved apart from ChatGPT's.

**Claude's status.** "Check" runs `claude --version` and `claude auth status`; no model request is sent. The app shows the plan and version and drops the email, organization and token fields. When Claude is not signed in, or not with a claude.ai subscription, the panel says to sign in in the Claude app or with `claude auth login`. The app never signs in for the user.

**Chat command.** Each turn runs:

`claude -p --output-format stream-json --verbose --include-partial-messages --tools WebSearch,WebFetch --allowedTools WebSearch,WebFetch --permission-mode dontAsk --disallowedTools 'mcp__*' --strict-mcp-config [--model …] [--effort …] (--session-id <new uuid> | --resume <uuid>)`

- The prompt goes in through stdin, so text starting with "-" is never read as an option.
- It runs in the app's empty `claude-work` folder.
- API-key and cloud-provider variables are removed from the environment.
- The conversation is saved by the CLI under that folder, like any Claude Code session.

**Models and levels.** The models are the CLI's aliases: Sonnet, Opus, Haiku and Fable, plus "Claude default". The levels are `--effort` low, medium, high, xhigh and max. Which models a plan allows is Anthropic's decision; an unavailable one returns the CLI's own error, shown in the chat.

**Stop.** The CLI runs in its own process group, and Stop ends the whole group.

**Claude's limits.** The CLI reports them in a `rate_limit_event` line of its stream-json output, with each answer.

- The app shows the 5-hour and weekly windows: utilization as a percent and the reset time.
- The per-window breakdown is marked internal by the CLI. It is read defensively, with the documented top-level fields as the fallback.
- No other way to read them was found that avoids a request: `/usage` is interactive, and the app does not read the sign-in token to call Anthropic's servers.
- So they appear only after an answer. The last values are kept in `claude-limits.json` with the time they were read. Windows whose reset time has passed are dropped, and with no data nothing is shown.

## Every AI task on the chosen account (built 2026-12-05)

Built on the user's request to finish 8.2. The open question about Anthropic's permission for a third-party product (section "Official evidence and the unresolved conflict") is not settled by this; shipping it is the user's decision.

**Which account a task uses.**

- The switch at the bottom of the menu is now "AI account" for the whole app: search, chat and every other AI task.
- Four dialogs can choose another account, model and level for that one task, with the shared picker `shared/ui/AccountModelSelect`:
  - search parameters;
  - Fill Basic Information;
  - Fill Expected Salary;
  - Create summary.
- Choosing an account there takes that account's own model and level, so a setting of one account never carries over to the other.
- An account that is not ready cannot be chosen. Demo mode allows both, because the test adapter answers there.
- These tasks use the menu's account:
  - building preferences;
  - suggesting interest areas;
  - verifying a vacancy;
  - importing roles and stack.

  "Choose directions" uses the account and model of the search draft.

**How it runs.** `ProviderRouter` (`src/main/claude-code/adapter.ts`) gives every session to the account the task chose, else the menu's account. A started session stays on its account. `ClaudeResearchAdapter` implements the same `ResearchAdapter` interface as the Codex adapter:

- each ask is `claude -p --output-format stream-json --verbose … --json-schema <schema>` with the prompt on stdin;
- the first ask of a session uses `--session-id <uuid>`, later asks (batches, repairs) use `--resume`;
- the structured answer comes from `structured_output`;
- web searches and opened pages are reported as progress;
- cancel ends the process group;
- API-key and cloud-provider variables are removed.

**Web access.**

- **Live tasks:** `--tools WebSearch,WebFetch` with `--permission-mode dontAsk`.
- **Offline tasks:** `--tools ''`, so no tool at all. A tool call seen in the stream also fails the task with `offlineToolUsed`, the same double guard as for Codex.
- **Both:** no MCP servers (`--disallowedTools 'mcp__*' --strict-mcp-config`), and never `--bare`.

**Readiness and errors.**

- Before a task starts, the app checks the chosen account. An unusable Claude account gives `claudeUnavailable` (not found, signed out, not a claude.ai subscription, or disconnected); the task never falls back to ChatGPT.
- The limit and sign-in error texts no longer name ChatGPT.

**What a run records.**

- Search runs record `adapter: "claude"` and the model. The brief shows "AI account and model", and the history shows the account.
- Scheduled runs use the menu's account at run time. If Claude is not ready, the run is skipped with that reason. Choosing the account inside a schedule waits for stage 12*, while the schedule page is disabled.

**Claude account panel.**

- **Sign in** runs the official `claude auth login` (browser). The app never sees credentials.
- **Disconnect from this app** only stops this app from using Claude. `claude auth logout` is not offered, because it would sign the user out of Claude Code everywhere.
- **Connect** reverses Disconnect.

**Not verified.**

- A real search or other task through Claude: only the fake CLI was used, plus one real "OK" request in the earlier technical check.
- A real `claude auth login` from the app.
- Blocking a not-ready account outside demo mode, inside the app.
- Windows.

## Conditional implementation sequence for 8.2

Proposed engineering plan; not started:

1. Resolve the product boundary with Anthropic using its [sales/contact route](https://www.anthropic.com/contact-sales), referenced by the legal documentation. Provide a concrete description: local Electron app, each user's Pro account, original binary and native login, application-issued tasks, schedules, no server credential handling or resale. Ask explicitly whether this falls under the native-binary exception and whether SDK prior approval is granted. No message was sent in this investigation.
2. If approved, use the official `@anthropic-ai/claude-agent-sdk` or the documented CLI subprocess. The [TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript) supports `pathToClaudeCodeExecutable` pointing to a separately installed original binary. Authentication stays inside Claude Code; the app stores provider settings and safe status, not session tokens.
3. Execute the Pro verification above, then implement a Claude adapter beside `CodexResearchAdapter`. Extend its current `name: 'codex' | 'fake'` contract and shared settings/history deliberately. Add the shared provider/account/model control at the locations listed below.
4. Verify streaming, cancellation, schema validation, available models and limit errors. Test `web: 'live'` and `web: 'off'` separately. In the latter, technically deny all external-data paths; merely denying WebSearch is insufficient when Bash, WebFetch, MCP or other tools can reach outside data.
5. Verify independent ChatGPT/Claude status and logout, EN/RU, migration, per-operation selection and schedules. Mark 8.2 complete only after these checks, not after a successful CLI greeting.

## Subscription alternatives with a different UX

**Native session:** open a user-controlled, unmodified Claude Code terminal session. The user signs in and submits the task there; prepare export/import of our app's data and validated results. This follows the native-session model rather than claiming a drop-in automatic adapter. Terminal embedding and packaging remain engineering work.

**MCP:** expose selected job-searcher operations as tools; the user starts the task in Claude. Proposed local sequence:

1. Implement a local stdio MCP server with profile/context reads and result submission tied to a run ID. This server does not exist yet. Validate submissions using our application contracts and preserve confirmation before persistence.
2. Register the implemented server with the official CLI:

   ```sh
   claude mcp add --transport stdio job-searcher -- /absolute/path/to/job-searcher-mcp
   ```

   The path is a future executable, not an existing project command. Start `claude`, inspect `/mcp`, then ask Claude to use job-searcher tools. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp).

3. For claude.ai instead, implement a remote reachable MCP service, then add it through Customize → Connectors → Add → Custom → Web. Claude connects from Anthropic's cloud; a loopback server inside Electron alone will not work. [Connector instructions](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

These are possible integration designs, not implemented features. They change task initiation and do not establish an in-app automatic provider or background scheduler.

## Decision and verification boundary

The 2026-12-04 user decision to stop is historical. The 2026-12-05 request reopens research; it does not establish Anthropic approval. The first research item is complete with the qualified findings above. The remaining implementation items stay pending clarification/approval or an explicit choice of the different native-session/MCP UX. Paid API access has not been substituted.

Only documentation and repository contracts were inspected. No user credentials were accessed, no Claude tokens were consumed, and no live integration behavior is claimed.

## For later: where the app chooses a model today

If 8.2 is reopened, these are the places a shared provider → account → model control would replace or feed (inventory from the code on 2026-12-04).

| Place                          | Where                                                                | Model choice today                                 | Web access |
| ------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------- | ---------- |
| Side menu (global)             | `features/select-model` (`ModelPicker`), `widgets/sidebar-account`   | App model and effort, saved in settings            | —          |
| Search parameters              | `widgets/launch-search` (`blocks.tsx`), `src/main/search/service.ts` | Per run, defaults to the app's                     | live       |
| Choose directions              | `src/main/search/directions.ts`                                      | App's                                              | off        |
| Chat                           | `pages/chat`, `src/main/codex-chat.ts`                               | App's                                              | live       |
| Build preferences              | `src/main/preferences/service.ts`                                    | App's                                              | off        |
| Suggest interest areas         | `src/main/interest-areas/service.ts`                                 | App's                                              | off        |
| Fill basic company information | `features/fill-company-info`, `src/main/company-info/service.ts`     | Per run (a light model suggested)                  | live       |
| Verify vacancy                 | `src/main/job-verify/service.ts`                                     | App's                                              | live       |
| Fill expected salary           | `features/fill-salary`, `src/main/salary/service.ts`                 | Per run (a light model suggested)                  | live       |
| Resume summary                 | `features/summarize-resume`, `src/main/resume-summary/service.ts`    | Per run (the app's by default, a stronger offered) | off        |
| Import roles and stack         | `features/import-role-rules`, `src/main/resume-roles/service.ts`     | App's                                              | off        |
| Scheduled searches             | `src/main/scheduler.ts`                                              | App's                                              | live       |

All of them reach the model through one interface, `ResearchAdapter.startSession({ web, model, effort })` in `src/main/search/adapters.ts` (the chat through `CodexChat`). A second provider would mean a second adapter behind that interface; the "web off" guarantee, now enforced by the Codex thread settings and an event check, would need its own enforcement for that provider.
