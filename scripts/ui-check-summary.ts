/**
 * End-to-end check of plan 9.1 in the real app (demo mode: fake Codex, no plan usage, throwaway data):
 * - the search dialog without a summary: "Resume summary" disabled, with a link to create one on About me;
 * - "Create summary" opens a dialog (model, what is sent), runs, saves; the text is editable and saved by Save;
 * - a second generation needs the replacement to be confirmed;
 * - a changed resume marks the summary outdated; "Keep as current" clears the mark;
 * - the search dialog: Full resume / Resume summary, only the chosen text shown, brief and run record name it;
 * - Russian in a compact window.
 * Screenshots go to out/ui-check-summary/ (ignored by git).
 *
 * Usage: npm run ui:check-summary
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-summary')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

const RESUME = [
  'Jane Doe, jane@example.com',
  'Senior Frontend Engineer at Acme, 2019–2024: React, TypeScript, data visualization.',
  'Cut page load time by 40%.',
  'Hobbies: chess.'
].join('\n')

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const launch = page.locator('dialog.launch-dialog[open]')
const resumeBlock = launch
  .locator('details.launch-block')
  .filter({ has: page.locator('summary', { hasText: /^Resume/ }) })
const card = page.locator('#profile-summary-card')
/** The card's own buttons (its dialog sits inside it too). */
const cardButton = (name: string) => card.locator(':scope > .toolbar button', { hasText: name })
const saveProfile = () => page.locator('.save-bar button.primary').click()

try {
  await page.evaluate(async (text) => {
    const api = (
      window as unknown as {
        api: {
          profile: { saveResumeText(t: string): Promise<void> }
          interestAreas: { add(a: { name: string; description: string; examples: string[] }): Promise<unknown> }
        }
      }
    ).api
    await api.profile.saveResumeText(text)
    await api.interestAreas.add({ name: 'Observability', description: '', examples: [] })
  }, RESUME)
  await page.reload()
  await page.locator('nav.sidebar').waitFor()

  // ---- the search dialog before any summary ----
  await ui.open('Search')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  await launch.waitFor()
  await resumeBlock.locator('summary').click()
  const fullRadio = resumeBlock.getByRole('radio', { name: /Full resume/ })
  const summaryRadio = resumeBlock.getByRole('radio', { name: /Resume summary/ })
  check(await fullRadio.isChecked(), 'dialog: the full resume is chosen by default')
  check(await summaryRadio.isDisabled(), 'dialog: the summary cannot be chosen without one')
  check((await resumeBlock.innerText()).includes('No summary saved yet.'), 'dialog: explains that no summary is saved')
  await shot(page, '01-dialog-no-summary')
  await resumeBlock.locator('button', { hasText: 'Create a summary' }).click()
  await card.waitFor()
  await page.waitForTimeout(200)
  check(
    await cardButton('Create summary').evaluate((el) => el === document.activeElement),
    'the link leads to About me and focuses "Create summary"'
  )
  check((await card.innerText()).includes('No summary yet.'), 'card: no summary yet')

  // ---- generation ----
  await cardButton('Create summary').click()
  const gen = page.locator('dialog[open]', { hasText: 'Create a resume summary' })
  await gen.waitFor()
  check((await gen.innerText()).includes('web search is off'), 'generation dialog: says web search is off')
  check(
    (await gen.innerText()).includes(`your saved resume (${RESUME.length} characters)`),
    'generation dialog: names what is sent'
  )
  check((await gen.locator('select').count()) === 3, 'generation dialog: account, model and effort selects')
  check((await gen.innerText()).includes('A stronger model'), 'generation dialog: suggests a stronger model')
  check((await gen.locator('input[type=checkbox]').count()) === 0, 'first generation: nothing to confirm replacing')
  await shot(page, '02-generation-dialog')
  await gen.locator('button.primary', { hasText: 'Create summary' }).click()
  await gen.locator('[role=status]', { hasText: 'Creating the summary' }).waitFor()
  check(true, 'progress is shown while it runs')
  await gen.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  await page.locator('#profile-summary').waitFor({ timeout: 10_000 })
  check((await card.innerText()).includes('The summary is ready and saved.'), 'the result is saved and announced')
  check((await page.locator('#profile-summary').inputValue()).startsWith('DEMO'), 'the summary text is shown')
  check((await card.innerText()).includes('Left out on purpose:'), 'what was left out is shown')
  check(/Resume: \d+ characters · summary: \d+ characters/.test(await card.innerText()), 'sizes are compared')
  check((await page.locator('.save-bar .save-status').innerText()).includes('saved'), 'nothing left unsaved')
  await shot(page, '03-summary-made')

  // ---- edit, save ----
  await page.locator('#profile-summary').fill('Senior Frontend Engineer, Acme 2019–2024. React, TypeScript.')
  check((await page.locator('.save-bar .save-status').innerText()).includes('Unsaved'), 'an edit is unsaved')
  await saveProfile()
  await page.waitForTimeout(300)
  check((await card.innerText()).includes('edited by you'), 'saved edit: "edited by you"')

  // ---- second generation needs confirming the replacement ----
  await cardButton('Update summary').click()
  await gen.waitFor()
  const start = gen.locator('button.primary', { hasText: 'Create summary' })
  check(await start.isDisabled(), 'replacing: Start is disabled until confirmed')
  check((await gen.innerText()).includes('It includes your edits'), 'replacing: warns about the edits')
  await gen.locator('input[type=checkbox]').check()
  check(!(await start.isDisabled()), 'replacing: enabled after confirming')
  await gen.locator('button', { hasText: 'Cancel' }).click()
  await page.waitForTimeout(200)
  check(
    (await page.locator('#profile-summary').inputValue()).includes('React, TypeScript.'),
    'cancel keeps the summary'
  )

  // ---- outdated after a resume change ----
  await page.locator('#profile-resume').fill(`${RESUME}\nGerman B1.`)
  check(await cardButton('Update summary').isDisabled(), 'unsaved resume edits: generation waits for Save')
  await saveProfile()
  await page.waitForTimeout(300)
  check((await card.innerText()).includes('The resume changed after this summary was made'), 'marked outdated')
  await shot(page, '04-stale')
  await card.locator('button', { hasText: 'Keep as current' }).click()
  await page.waitForTimeout(300)
  check(!(await card.innerText()).includes('The resume changed after'), '"Keep as current" clears the mark')

  // ---- the search with the summary ----
  await ui.open('Search')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  await launch.waitFor()
  await resumeBlock.locator('summary').click()
  check(!(await summaryRadio.isDisabled()), 'dialog: the saved summary can be chosen now')
  await summaryRadio.check()
  check(await resumeBlock.locator('#launch-resume-summary').isVisible(), 'dialog: the summary text is shown')
  check((await resumeBlock.locator('#launch-resume').count()) === 0, 'dialog: the full text is not shown')
  check(
    (await resumeBlock.innerText()).includes('The full resume stays required'),
    'dialog: the full resume stays required'
  )
  check(
    ((await resumeBlock.locator('.launch-block-summary').innerText()) ?? '').startsWith('summary,'),
    'block summary line names the summary'
  )
  await resumeBlock.locator('#launch-resume-summary').fill('')
  check(
    await launch.locator('button', { hasText: 'Check parameters' }).isDisabled(),
    'an empty summary blocks the check'
  )
  await resumeBlock.locator('#launch-resume-summary').fill('Frontend engineer, React. Edited for this run.')
  await shot(page, '05-dialog-summary')
  await launch.locator('button', { hasText: 'Check parameters' }).click()
  const brief = page.locator('dialog.launch-brief-dialog[open]')
  await brief.waitFor()
  const briefText = await brief.locator('.launch-brief').innerText()
  check(
    briefText.includes('summary edited for this run (46 characters, the full resume is not sent)'),
    'brief: names the summary and its exact length'
  )
  await shot(page, '06-brief')
  await brief.locator('button', { hasText: 'Start search' }).click()
  await page.locator('.search-status[data-state="finished"]').waitFor({ timeout: 20_000 })
  const logs = page.locator('details.search-logs')
  await logs.locator('> summary').click()
  check((await logs.innerText()).includes('resume summary (46 characters)'), 'run record: the resume summary was sent')
  const changes = logs
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: 'Differs from your settings' }) })
    .first()
  await changes.locator('summary').click()
  const changesText = await changes.innerText()
  check(
    changesText.includes('Resume summary instead of the full text') && changesText.includes('Resume summary edited'),
    'run record: the run-only changes name the summary'
  )
  await shot(page, '07-run')

  // ---- Russian, compact window ----
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Обо мне и резюме')
  await page.locator('#profile-block-resume .collapsible-toggle').click()
  await card.waitFor()
  check((await card.innerText()).includes('Выжимка для поиска'), 'RU: card title')
  check((await cardButton('Обновить выжимку').count()) === 1, 'RU: update button')
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  await card.scrollIntoViewIfNeeded()
  await shot(page, '08-ru-compact')
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
