/**
 * End-to-end check of plan 9.3 "Import roles and stack" in the real app (demo mode: fake Codex, throwaway data):
 * two groups in the dialog, main-stack items ticked and others not, editing and unticking, Cancel and Escape change
 * nothing, confirming fills the draft of "Role search rules" without duplicates and without saving, a repeated import
 * marks what is already there, Russian in a compact window. Screenshots go to out/ui-check-role-import/.
 *
 * Usage: npm run ui:check-role-import
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-role-import')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

const RESUME = [
  'Senior Frontend Engineer at Acme: React, TypeScript, interactive SVG charts.',
  'Set up Nx monorepos for four product teams. Some Vue and GraphQL.'
].join('\n')

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const dialog = page.locator('dialog.role-import-dialog')
const button = page.locator('.role-import > .toolbar button', { hasText: 'Import roles and stack' })
const roles = page.locator('#profile-rules-targetRoles')
const stackField = page.locator('#profile-rules-requiredFrameworksAnyOf')
const rows = (group: string) => dialog.locator(`section[aria-labelledby="${group}-title"] li`)

try {
  await page.evaluate(async (text) => {
    const api = (window as unknown as { api: { profile: { saveResumeText(t: string): Promise<void> } } }).api
    await api.profile.saveResumeText(text)
  }, RESUME)
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('About me & resume')
  await page.locator('#profile-block-resume .collapsible-toggle').click()
  await page.locator('#profile-block-roleRules .collapsible-toggle').click()
  await roles.fill('Senior Frontend Engineer')
  // The demo profile starts with a stack rule; start this check from an empty one.
  await stackField.fill('')
  check(await button.isVisible(), 'the button is under the resume')

  // ---- Cancel changes nothing ----
  await button.click()
  await dialog.locator('section[aria-labelledby="role-import-stack-title"]').waitFor({ timeout: 10_000 })
  const text = await dialog.innerText()
  check(
    text.includes('Will be added to Target roles') && text.includes('Will be added to the stack'),
    'two explicit groups'
  )
  check(text.includes('Experience is not a wish'), 'explains that experience is not a search rule by itself')
  check(text.includes('The stack rule is empty now'), 'explains how the stack rule will treat the items')
  const stackRows = rows('role-import-stack')
  const names = await stackRows
    .locator('input[type=text]')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
  check(names.includes('React') && names.includes('Nx') && names.includes('Vue'), `stack found: ${names.join(', ')}`)
  const ticked = await stackRows
    .locator('input[type=checkbox]')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked))
  check(ticked[0] && ticked[1] && ticked.slice(2).every((x) => !x), 'main-stack items ticked, the others not')
  check(
    (await rows('role-import-roles').first().innerText()).includes('already in the rules'),
    'a role already set is marked'
  )
  await shot(page, '01-dialog')
  await dialog.locator('button', { hasText: /^Cancel$/ }).click()
  check((await roles.inputValue()) === 'Senior Frontend Engineer', 'Cancel: target roles unchanged')
  check((await stackField.inputValue()) === '', 'Cancel: stack unchanged')

  // ---- Escape closes without changes ----
  await button.click()
  await stackRows.first().waitFor({ timeout: 10_000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  check(!(await dialog.evaluate((d) => (d as HTMLDialogElement).open)), 'Escape closes the dialog')
  check((await stackField.inputValue()) === '', 'Escape: stack unchanged')

  // ---- edit, untick, confirm ----
  await button.click()
  await stackRows.first().waitFor({ timeout: 10_000 })
  await stackRows.nth(0).locator('input[type=text]').fill('React.js')
  await stackRows.nth(1).locator('input[type=checkbox]').uncheck()
  await stackRows.nth(2).locator('input[type=checkbox]').check()
  const apply = dialog.locator('button.primary')
  check((await apply.innerText()).includes('(2)'), 'the apply button counts the picked items')
  await apply.click()
  await page.waitForTimeout(200)
  check((await roles.inputValue()) === 'Senior Frontend Engineer', 'a role already there is not added twice')
  check((await stackField.inputValue()) === `React.js\n${names[2]}`, `stack draft: ${await stackField.inputValue()}`)
  const status = await page.locator('.save-bar .save-status').innerText()
  check(status.includes('Not saved yet'), 'the change is in the draft, not saved')
  check(
    (await page.locator('#profile-block-roleRules .collapsible-toggle').getAttribute('aria-expanded')) === 'true',
    'role rules are open'
  )
  await shot(page, '02-applied')

  // ---- a repeated import marks what is in the draft ----
  await button.click()
  await stackRows.first().waitFor({ timeout: 10_000 })
  check((await dialog.innerText()).includes('Adding more makes the rule accept more jobs'), 'stack rule set: explained')
  const already = await stackRows.filter({ hasText: 'already in the rules' }).count()
  check(already === 1, `the technology added before is marked (${already})`)
  await dialog.locator('button', { hasText: /^Cancel$/ }).click()
  await page.locator('.save-bar button.primary').click()
  await page.waitForTimeout(300)
  check((await page.locator('.save-bar .save-status').innerText()).startsWith('Saved'), 'Save stores the rules')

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
  await page.locator('.role-import > .toolbar button', { hasText: 'Перенести роли и стек' }).click()
  await stackRows.first().waitFor({ timeout: 10_000 })
  const ru = await dialog.innerText()
  check(ru.includes('Будет добавлено в искомые роли') && ru.includes('Будет добавлено в стек'), 'RU: groups')
  check(
    await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
    'compact window: the dialog has no sideways scroll'
  )
  await shot(page, '03-ru-compact')
  await dialog.locator('button', { hasText: 'Отмена' }).click()
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
