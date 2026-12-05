# AI accounts

**English** · [Русский](ru/01-ai-accounts.md)

[README](../README.md) · Next: [About me & resume](02-profile-and-resume.md)

Connect the account whose allowance you want to use. You can keep ChatGPT and Claude connected at the same time; the selected account is the default for AI work, and some task dialogs let you choose another for that task.

## ChatGPT

1. Select **ChatGPT** at the bottom of the sidebar. Expand the account block if it is collapsed.
2. Click **Sign in with ChatGPT** and complete OpenAI's browser flow.
3. Check the signed-in indicator. Choose a model and reasoning level, or keep the default.
4. Send a short message in **Chat (test)** to test an actual response.

The app bundles the official Codex CLI. Its separate login does not reuse the account from another Codex installation. Signing out here affects this app's Codex login.

## Claude: install, sign in, check

Install the official **Claude Code** executable. Anthropic provides native installations for macOS and Windows; follow its [current setup guide](https://code.claude.com/docs/en/setup).

For macOS, its documented native installer is:

```sh
curl -fsSL https://claude.ai/install.sh | bash
```

For Windows, use **PowerShell**:

```powershell
irm https://claude.ai/install.ps1 | iex
```

Open a new terminal after installation, then check and sign in:

```sh
claude --version
claude auth login
claude auth status
```

Choose your Claude subscription account. [Anthropic's authentication guide](https://code.claude.com/docs/en/authentication) explains the browser flow. An API/Console login is a different billing route and is not accepted as a subscription connection by Job Searcher.

Then, in Job Searcher:

1. Select **Claude** and press **Check**. It checks the version and sign-in status; it does not send a model request.
2. If the app finds Claude Code but reports no sign-in, use **Sign in** to open Claude's official browser flow, or complete the terminal login above. Press **Check** afterward.
3. Look for the signed-in subscription status and Claude Code version.
4. Choose a model, open **Chat (test)**, check **Account: Claude**, and send “Reply with OK.” A response verifies model access, not just the presence of credentials. It uses plan allowance.

Claude Code is required because it is the official local program this app invokes for subscription-backed requests. Job Searcher does not use an unofficial web API or copy browser cookies. A login on claude.ai alone is insufficient. The Claude desktop app can supply a Code executable on macOS, but its Code installation and authentication must be discoverable by **Check**.

**Windows limitation:** the current executable finder uses macOS paths and looks for `claude` on PATH; native `claude.exe` discovery has not been implemented and validated. Installing Claude Code on Windows does not by itself establish that this checkout can find it. An explicit `CLAUDE_CODE_PATH` pointing to the executable is available as a workaround to try when launching Job Searcher; end-to-end Windows behavior is unverified. WSL-only installation is not automatically available to a native Windows desktop process.

## Models, limits and disconnection

- Model access depends on your plan. A visible Claude model alias is not a guarantee your account can use it.
- More reasoning can take longer and use more allowance; it does not guarantee a better result.
- ChatGPT usage indicators can be refreshed without a model request. Claude limits are shown when reported with a response; missing indicators do not mean unlimited usage.
- **Disconnect from this app** stops Job Searcher from using Claude. It leaves your Claude Code sign-in intact for other tools. **Connect** enables this app's use again.
- Selecting another account does not sign out of the first one. It starts a fresh test chat and does not change a running task's provider.

## If it does not work

| What you see                             | What to do                                                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Claude Code not found                    | Verify `claude --version`; restart the app after installation. See the Windows limitation above |
| Claude not signed in                     | Complete the official Claude Code sign-in, then Check                                           |
| A non-subscription authentication method | Switch Claude Code to your subscription account, then Check                                     |
| Check succeeds but chat fails            | Read the error: model access, account limits and network access are separate from login         |
| Plan limit reached                       | Wait for the reported reset or choose another connected provider explicitly                     |

Never paste credentials or tokens into the test chat. For the documented subscription-policy boundary and what has actually been tested, see [AI provider research](../docs/AI-PROVIDERS.md).
