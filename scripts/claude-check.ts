/**
 * Plan 8.2, technical check of the user's installed Claude Code (see docs/AI-PROVIDERS.md):
 * 1. every Claude Code executable the app can find (also outside PATH) and its version;
 * 2. auth overrides in the environment (names only; they are removed for every CLI run);
 * 3. `claude auth status`, safe fields only (no email, organization or tokens) — no model request;
 * 4. only with `--call`: one minimal offline request `Reply with exactly OK` through the subscription.
 *    Step 4 SPENDS PLAN USAGE; it never runs without the flag.
 *
 * Usage: npm run claude:check [-- --call]
 */
import {
  authOverrides,
  claudeAuthStatus,
  claudePrintOffline,
  claudeVersion,
  findClaudeBinaries,
  usesSubscription
} from '../src/main/claude-code/cli'

const found = findClaudeBinaries()
console.log(`Claude Code executables found: ${found.length}`)
for (const b of found) console.log(`- ${b.source}: ${b.path} (version ${(await claudeVersion(b.path)) ?? 'unknown'})`)
const overrides = authOverrides(process.env)
console.log(
  `Auth overrides in this environment: ${overrides.length ? overrides.join(', ') : 'none'} (removed for every run)`
)
const best = found[0]
if (!best) {
  console.log('\nNo Claude Code CLI found: install it, or set CLAUDE_CODE_PATH.')
  process.exit(1)
}
const status = await claudeAuthStatus(best.path)
console.log(`\nauth status (${best.source}):`, status ?? 'not the documented JSON')
console.log(`Uses the claude.ai subscription: ${usesSubscription(status) ? 'yes' : 'NO'}`)

if (!process.argv.includes('--call')) {
  console.log('\nNo request sent. Run with --call to send one minimal request (spends plan usage).')
  process.exit(0)
}
if (!usesSubscription(status)) {
  console.log('\nNot sending: the CLI is not signed in with a claude.ai subscription.')
  process.exit(1)
}
console.log('\nSending one minimal offline request…')
const result = await claudePrintOffline(best.path, 'Reply with exactly OK. Do not use tools.')
console.log(JSON.stringify(result, null, 2))
process.exitCode = result.ok && result.text?.trim() === 'OK' ? 0 : 1
