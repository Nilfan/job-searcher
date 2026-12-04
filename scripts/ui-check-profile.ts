/**
 * End-to-end check of plan 7.10 on "About me & resume" in the real app (demo mode: fake Codex, no plan usage,
 * throwaway data). Collapsible blocks with their descriptions, the draft kept while blocks are toggled, a save error
 * opening its block, the country search cleared after a pick (mouse and keyboard), role search rules and company
 * restrictions as separate blocks, interest areas with a pencil and a cross, Russian in a compact window.
 * Screenshots go to out/ui-check-profile/ (ignored by git).
 *
 * Usage: npm run ui:check-profile
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { COUNTRY_SEARCH_DEBOUNCE_MS } from '../src/renderer/src/shared/ui/CountryMultiSelect'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-profile')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const block = (id: string) => page.locator(`#profile-block-${id}`)
const toggle = (id: string) => block(id).locator('.collapsible-toggle')

try {
  await ui.open('About me & resume')
  const ids = ['resume', 'wishes', 'areas', 'roleRules', 'companyRules', 'data']
  const order = await page.locator('section.collapsible').evaluateAll((els) => els.map((e) => e.id))
  check(
    JSON.stringify(order) === JSON.stringify(ids.map((i) => `profile-block-${i}`)),
    `block order: ${order.join(', ')}`
  )
  for (const id of ids) {
    check((await toggle(id).getAttribute('aria-expanded')) === 'false', `${id}: starts closed (aria-expanded=false)`)
    check(
      (await block(id).locator('.collapsible-desc').innerText()).length > 10,
      `${id}: description shown when closed`
    )
  }
  check(
    (await block('roleRules').locator('.collapsible-toggle').innerText()).includes('Role search rules'),
    'the rules block is called "Role search rules"'
  )
  check((await page.getByText('Soft preferences').count()) === 0, 'no "Soft preferences" block')
  check((await page.getByText('Interesting product domains').count()) === 0, 'no "Interesting product domains" field')
  await shot(page, '01-closed')

  // Several blocks open at once; toggling keeps the draft and does not save.
  await toggle('roleRules').click()
  await toggle('companyRules').click()
  check((await toggle('roleRules').getAttribute('aria-expanded')) === 'true', 'roleRules opens (aria-expanded=true)')
  const targets = page.locator('#profile-rules-targetRoles')
  check(await targets.isVisible(), 'Target roles are among the role search rules')
  check(
    (await block('companyRules').locator('.country-select').count()) === 1 &&
      (await block('roleRules').locator('.country-select').count()) === 0,
    'company exclusion countries are a separate block, not a role rule'
  )
  await targets.fill('Senior Frontend Engineer\nEngineering Manager')
  await toggle('roleRules').click()
  await toggle('roleRules').click()
  check((await targets.inputValue()).includes('Engineering Manager'), 'closing and opening a block keeps the draft')
  check((await page.locator('.save-bar .save-status').innerText()).includes('Unsaved'), 'toggling does not save')
  // Keyboard: the toggle is a button.
  await toggle('roleRules').focus()
  await page.keyboard.press('Enter')
  check((await toggle('roleRules').getAttribute('aria-expanded')) === 'false', 'Enter on the title closes the block')
  await page.keyboard.press('Space')
  check((await toggle('roleRules').getAttribute('aria-expanded')) === 'true', 'Space opens it again')

  // mustNotClaim lives with the resume.
  await toggle('resume').click()
  check(await page.locator('#profile-rules-mustNotClaim').isVisible(), '"Never claim" is in the resume block')
  await toggle('resume').click()

  // A save error opens the block that holds the field.
  await toggle('wishes').click()
  await page.locator('#profile-salary').fill('-5')
  await toggle('wishes').click()
  check((await toggle('wishes').getAttribute('aria-expanded')) === 'false', 'setup: wishes closed with a bad salary')
  await page.locator('.save-bar button.primary').click()
  await page.waitForTimeout(200)
  check((await toggle('wishes').getAttribute('aria-expanded')) === 'true', 'a validation error opens its block')
  check(
    await page.locator('#profile-salary').evaluate((el) => el === document.activeElement),
    'focus goes to the field with the error'
  )
  await page.locator('#profile-salary').fill('')

  // Country search (7.10): a pick clears the field and shows the whole list again.
  const geo = block('wishes').locator('.country-select').first()
  const input = geo.locator('input[role=combobox]')
  await input.fill('Pol')
  await page.waitForTimeout(COUNTRY_SEARCH_DEBOUNCE_MS + 100)
  await geo.locator('[role=option]', { hasText: 'Poland' }).click()
  check((await input.inputValue()) === '', 'mouse pick: the search field is cleared')
  check(await geo.locator('.tag', { hasText: 'Poland' }).isVisible(), 'mouse pick: the country stays as a tag')
  await page.waitForTimeout(COUNTRY_SEARCH_DEBOUNCE_MS + 100)
  check(
    (await geo.locator('[role=option]').count()) > 100,
    'mouse pick: the full list is back, the old search does not return'
  )
  await input.fill('Spa')
  await page.waitForTimeout(COUNTRY_SEARCH_DEBOUNCE_MS + 100)
  await input.press('Enter')
  check((await input.inputValue()) === '', 'keyboard pick: the search field is cleared')
  check(await geo.locator('.tag', { hasText: 'Spain' }).isVisible(), 'keyboard pick: Spain added')
  await input.fill('Ital')
  await geo.locator('.tag', { hasText: 'Spain' }).locator('button').click()
  check((await input.inputValue()) === 'Ital', 'removing a tag keeps the typed search')
  await input.fill('')
  await page.keyboard.press('Escape')
  await shot(page, '02-wishes-countries')

  // Interest areas: pencil and cross with the shared confirmation.
  await toggle('areas').click()
  await block('areas').locator('button', { hasText: 'Add my own area' }).click()
  const name = block('areas').locator('.add-preference input').first()
  await name.fill('Developer tools')
  await block('areas').locator('.add-preference button[type=submit]').click()
  const area = block('areas').locator('.collapsible-body > ul.interest-areas > li').first()
  await area.waitFor()
  check(await area.locator('button.area-edit').isVisible(), 'area: pencil button')
  check(
    (await area.locator('button.area-edit').getAttribute('aria-label')) === 'Edit “Developer tools”',
    'pencil has an accessible name'
  )
  await area.locator('button.area-delete').click()
  const confirm = page.locator('dialog[open]', { hasText: 'Delete this interest area?' })
  await confirm.waitFor()
  await confirm.locator('button', { hasText: 'Cancel' }).click()
  check(
    (await block('areas').locator('.collapsible-body > ul.interest-areas > li').count()) === 1,
    'cancel keeps the area'
  )
  await area.locator('button.area-delete').click()
  await confirm.locator('button', { hasText: /^Delete$/ }).click()
  await page.waitForTimeout(300)
  check((await block('areas').locator('.collapsible-body > ul.interest-areas > li').count()) === 0, 'Delete removes it')
  await shot(page, '03-open-blocks')

  // ---- Russian, compact window ----
  await page
    .locator('.save-bar button', { hasText: 'Revert' })
    .click()
    .catch(() => {})
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Обо мне и резюме')
  check(
    (await block('roleRules').innerText()).includes('Правила поиска роли') &&
      (await block('companyRules').innerText()).includes('Ограничения компаний'),
    'RU: block titles'
  )
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  await shot(page, '04-ru-compact')
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
