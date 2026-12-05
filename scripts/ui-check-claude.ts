/**
 * Plan 8.2 (technical part) in the real app, demo mode, with a FAKE `claude` given through CLAUDE_CODE_PATH: no real
 * Claude request and no plan usage. Checks: both accounts at the bottom of the menu, Claude's status and "Check",
 * switching the account, Claude's models with five reasoning levels, the test chat through Claude (model, effort and
 * the resumed conversation reach the CLI), switching back to ChatGPT, a signed-out Claude after "Check", Russian.
 * Screenshots go to out/ui-check-claude/ (ignored by git).
 *
 * Usage: npm run ui:check-claude
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-claude')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

// ---- the fake CLI ----
const fakeDir = mkdtempSync(join(tmpdir(), 'job-searcher-fake-claude-'))
const log = join(fakeDir, 'calls.log')
const signedOut = join(fakeDir, 'signed-out')
const authLog = join(fakeDir, 'auth.log')
const fake = join(fakeDir, 'claude')
writeFileSync(
  fake,
  `#!/bin/sh
case "$1" in
  --version) echo "9.9.9 (Claude Code)"; exit 0;;
  auth)
    echo "$*" >> "${authLog}"
    if [ -e "${signedOut}" ]; then echo '{"loggedIn":false}'; else echo '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","subscriptionType":"pro","email":"hidden@example.com"}'; fi
    exit 0;;
esac
prompt=$(cat)
echo "$*" >> "${log}"
echo '{"type":"stream_event","event":{"type":"message_start","message":{"id":"m1"}}}'
printf '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Claude says: %s"}}}\\n' "$prompt"
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"five_hour","utilization":0.25,"resetsAt":4102444800,"unifiedWindows":{"five_hour":{"utilization":0.25,"resetsAt":4102444800},"seven_day":{"utilization":0.6,"resetsAt":4102444800}}},"session_id":"s"}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","usage":{"input_tokens":5,"cache_read_input_tokens":100,"output_tokens":3}}'
`
)
chmodSync(fake, 0o755)
process.env.CLAUDE_CODE_PATH = fake

const ui = await openApp({ width: 1280, height: 860 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const account = page.locator('.sidebar-account')
const claudeOption = account.locator('.provider-option', { hasText: 'Claude' })
const openaiOption = account.locator('.provider-option', { hasText: 'ChatGPT' })
const modelSelect = account.locator('.picker select').first()
const effortSelect = account.locator('.picker select').nth(1)

try {
  if ((await account.getAttribute('class'))?.includes('collapsed')) await account.locator('.account-toggle').click()

  // ---- ChatGPT chosen: only its part ----
  const claudePanel = account.locator('.claude-account')
  await claudeOption.locator('.status-dot.ok').waitFor({ timeout: 10_000 })
  check(await openaiOption.locator('input').isChecked(), 'ChatGPT is the account by default')
  await account.locator('.auth', { hasText: 'ChatGPT' }).waitFor()
  check(
    (await claudePanel.count()) === 0 && (await account.locator('.auth', { hasText: 'ChatGPT' }).count()) === 1,
    "ChatGPT chosen: only ChatGPT's sign-in, no Claude part"
  )
  check((await account.innerText()).includes('Plan usage'), "ChatGPT chosen: ChatGPT's plan usage")
  await shot(page, '01-openai-part')

  // ---- switch to Claude: only its part; its models and five levels ----
  await claudeOption.click()
  check(await claudeOption.locator('input').isChecked(), 'switched to Claude')
  await claudePanel.filter({ hasText: 'signed in with claude.ai' }).waitFor({ timeout: 10_000 })
  const panelText = await claudePanel.innerText()
  check(panelText.includes('(PRO)') && panelText.includes('Claude Code 9.9.9'), 'Claude: signed in, plan and version')
  check(!panelText.includes('hidden@example.com'), 'Claude: the email is not shown')
  check(
    (await account.locator('.auth', { hasText: 'ChatGPT' }).count()) === 0,
    "Claude chosen: ChatGPT's sign-in is hidden"
  )
  check(!(await account.innerText()).includes('Plan usage'), 'no Claude limits before any answer')
  check((await account.innerText()).includes('Used by search, chat and every AI task.'), 'says what the switch covers')
  const models = await modelSelect.locator('option').allInnerTexts()
  check(models.join('|') === 'Claude default|Sonnet|Opus|Haiku|Fable', `Claude models: ${models.join(', ')}`)
  await modelSelect.selectOption('opus')
  const efforts = await effortSelect.locator('option').allInnerTexts()
  check(efforts.slice(1).join('|') === 'low|medium|high|xhigh|max', `five reasoning levels: ${efforts.join(', ')}`)
  await effortSelect.selectOption('max')
  check((await account.locator('.account-summary').innerText()) === 'Claude · Opus', 'collapsed line: Claude · Opus')

  // ---- the chat through Claude ----
  await ui.open('Chat (test)')
  const chat = page.locator('.section.chat')
  check((await chat.locator('.chat-head .badge').innerText()) === 'Account: Claude', 'chat names the account')
  check(
    (await chat.locator('.note').innerText()).includes('Claude · model: Opus, reasoning: max'),
    'note after the model change'
  )
  const box = chat.locator('.composer textarea')
  await box.fill('hi')
  await box.press('Enter')
  await chat.locator('.msg.assistant .text', { hasText: 'Claude says: hi' }).waitFor({ timeout: 10_000 })
  check(true, 'answer streamed from Claude')
  check(
    (await chat.locator('.msg.assistant .usage').first().innerText()) === 'tokens: input 5 (cached 100), output 3',
    'usage shown, without a reasoning count the CLI does not report'
  )
  await box.fill('second')
  await box.press('Enter')
  await chat.locator('.msg.assistant .text', { hasText: 'Claude says: second' }).waitFor({ timeout: 10_000 })
  const calls = readFileSync(log, 'utf8').trim().split('\n')
  check(calls[0].includes('--model opus') && calls[0].includes('--effort max'), 'model and effort reach the CLI')
  const id = /--session-id (\S+)/.exec(calls[0])?.[1]
  check(Boolean(id) && calls[1].includes(`--resume ${id}`), 'the second message continues the same conversation')
  check(
    calls.every((c) => c.includes('--tools WebSearch,WebFetch') && !c.includes('--bare')),
    'web tools only'
  )
  // Claude's limits, as reported with the answer.
  const limits = account.locator('.limits')
  await limits.waitFor()
  const limitsText = await limits.innerText()
  check(
    limitsText.includes('Claude plan, as reported with the last answer') &&
      limitsText.includes('5-hour limit') &&
      limitsText.includes('25% used') &&
      limitsText.includes('Weekly limit') &&
      limitsText.includes('60% used'),
    `Claude limits after an answer: ${limitsText.replace(/\s+/g, ' ')}`
  )
  check((await limits.locator('button').count()) === 0, 'no refresh for Claude limits (they need a request)')
  await shot(page, '02-chat-claude')

  // ---- back to ChatGPT ----
  await openaiOption.click()
  check((await chat.locator('.chat-head .badge').innerText()) === 'Account: ChatGPT', 'chat follows the switch')
  check(
    (await claudePanel.count()) === 0 && !(await account.innerText()).includes('Claude plan'),
    "back to ChatGPT: Claude's part and limits are hidden"
  )
  await chat.locator('.messages .msg').first().waitFor({ state: 'detached' })
  check((await chat.locator('.messages .msg').count()) === 0, 'switching starts a new chat')
  check(
    (await modelSelect.count()) === 0 || !(await modelSelect.locator('option').allInnerTexts()).includes('Opus'),
    "ChatGPT does not show Claude's models"
  )

  // ---- Claude signs out: Check finds it ----
  writeFileSync(signedOut, '')
  await claudeOption.click()
  await account.locator('.claude-account button', { hasText: 'Check' }).click()
  await claudePanel.filter({ hasText: 'Claude: not signed in' }).waitFor()
  check((await claudePanel.innerText()).includes('The app never sees your credentials.'), 'signed out: how to sign in')
  // "Sign in" runs the CLI's own `claude auth login` (here the fake, which ends at once); the status is checked again.
  await claudePanel.locator('button', { hasText: 'Sign in' }).click()
  await claudePanel.filter({ hasText: 'Claude: not signed in' }).waitFor()
  check(readFileSync(authLog, 'utf8').includes('auth login'), 'Sign in runs the official `claude auth login`')
  check(!(await account.innerText()).includes('Claude plan'), 'signed out: no Claude limits shown')
  check(await box.isDisabled(), 'chat locked while Claude is not ready')
  check(
    (await chat.locator('.empty-state').innerText()).includes('Claude is not ready'),
    'empty chat explains Claude is not ready'
  )
  await shot(page, '03-claude-signed-out')
  rmSync(signedOut)
  await account.locator('.claude-account button', { hasText: 'Check' }).click()
  await claudePanel.filter({ hasText: 'signed in with claude.ai' }).waitFor()

  // ---- disconnect from the app, then connect ----
  await claudePanel.locator('button', { hasText: 'Disconnect from this app' }).click()
  await claudePanel.filter({ hasText: 'Claude is disconnected from this app' }).waitFor()
  check(await box.isDisabled(), 'disconnected: the chat does not use Claude')
  await claudePanel.locator('button', { hasText: 'Connect' }).click()
  await claudePanel.filter({ hasText: 'signed in with claude.ai' }).waitFor()
  check(true, 'connect again without a new sign-in')

  // ---- the account in a task dialog: the search parameters ----
  await page.evaluate(async () => {
    const api = (
      window as unknown as {
        api: {
          profile: { saveResumeText(t: string): Promise<void> }
          interestAreas: { add(a: { name: string; description: string; examples: string[] }): Promise<unknown> }
        }
      }
    ).api
    await api.profile.saveResumeText('Senior Frontend Engineer. React, TypeScript.')
    await api.interestAreas.add({ name: 'Observability', description: '', examples: [] })
  })
  // The page learns about data saved through the API on a reload, like in the other checks.
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Search')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  const launch = page.locator('dialog.launch-dialog[open]')
  await launch.waitFor()
  const accountSelect = launch.locator('.launch-run select').first()
  check((await accountSelect.inputValue()) === 'claude', "the search starts with the menu's account")
  const runModels = await launch.locator('.launch-run select').nth(1).locator('option').allInnerTexts()
  check(runModels.includes('Opus') && !runModels.includes('Codex default'), "the run's models are Claude's")
  const openaiItem = accountSelect.locator('option[value="openai"]')
  // Demo mode answers with the test adapter, so no account is blocked there (outside demo a not-ready one is).
  check(
    !(await openaiItem.isDisabled()) && (await openaiItem.innerText()) === 'ChatGPT',
    'demo mode: every account can be chosen for a task'
  )
  await launch.locator('button', { hasText: 'Check parameters' }).click()
  const brief = page.locator('dialog.launch-brief-dialog[open]')
  await brief.waitFor()
  check((await brief.innerText()).includes('AI account and model:'), 'the brief names the account')
  // Demo mode keeps no saved model for searches, so the account's default is named.
  check(/AI account and model:\s*Claude · /.test(await brief.innerText()), 'the brief: the run goes to Claude')
  await shot(page, '03b-brief-claude')
  await brief.locator('button', { hasText: /^Cancel$/ }).click()
  const discard = page.locator('dialog[open]', { hasText: 'Discard' })
  if (await discard.count())
    await discard
      .locator('button', { hasText: /Discard|Close/ })
      .first()
      .click()

  // ---- the resume summary says where the resume goes ----
  await ui.open('About me & resume')
  await page.locator('#profile-block-resume .collapsible-toggle').click()
  await page.locator('#profile-summary-card > .toolbar button', { hasText: 'Create summary' }).click()
  const gen = page.locator('dialog[open]', { hasText: 'Create a resume summary' })
  await gen.waitFor()
  check((await gen.innerText()).includes('Sent to Claude: your saved resume'), 'summary: sent to Claude')
  check((await gen.locator('select').first().inputValue()) === 'claude', 'summary: the menu account by default')
  check(
    (await gen.locator('select').nth(1).inputValue()) === 'opus' && !(await gen.innerText()).includes('Use Opus · max'),
    "summary: Claude's saved model (Opus · max), so no stronger option is offered"
  )
  await gen.locator('button', { hasText: 'Cancel' }).click()
  await ui.open('Chat (test)')

  // ---- Russian ----
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 700))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  if ((await account.getAttribute('class'))?.includes('collapsed')) await account.locator('.account-toggle').click()
  await claudePanel.filter({ hasText: 'вход через claude.ai' }).waitFor()
  check(
    (await account.innerText()).includes('Аккаунт AI') && (await claudeOption.locator('input').isChecked()),
    'RU: the switch, and the choice is kept after a reload'
  )
  check((await account.innerText()).includes('Новейший Opus'), 'RU: model description')
  check(
    (await account.innerText()).includes('Подписка Claude, по данным последнего ответа'),
    'Claude limits kept after a reload'
  )
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  await shot(page, '04-ru-compact')
} finally {
  await ui.close()
  rmSync(fakeDir, { recursive: true, force: true })
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
