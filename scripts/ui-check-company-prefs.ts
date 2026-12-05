/**
 * Check of plans 7.13–7.15 in the real app (demo mode: fake Codex, no plan usage, throwaway data). Companies →
 * Preferences: the (i) next to the tab label opens the explanation on hover and keyboard focus (the tab itself does
 * not); the red hint next to the disabled "Build company preferences" follows the actual reason, with the four
 * numbered steps apart from it: fill basic information → rate the companies → enabled. The company card: the star
 * scale behind the (i) next to "My interest", "Edit basic information" as a button and "Queue basic info" sharing
 * its state with the list checkbox. Plan 7.15: the steps and the count of unrated companies stay once the build is
 * possible, the count follows ratings and ignores the list filter, rated companies without basic information are
 * counted apart. Then Russian in a compact window. Screenshots go to out/ui-check-company-prefs/ (ignored by git).
 *
 * Usage: npm run ui:check-company-prefs
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-company-prefs')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

type Api = {
  companies: {
    add(name: string): Promise<{ id: number; name: string }[]>
    setRating(id: number, rating: number | null): Promise<unknown>
  }
  companyInfo: { fill(ids: number[], model: null, effort: null, update: boolean): Promise<unknown> }
  settings: { setLanguage(l: string): Promise<void> }
}

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

const panel = page.locator('#companies-panel-preferences')
const tab = page.locator('#companies-tab-preferences')
const infoButton = page.locator('.tab-with-info .field-info button')
const tip = page.locator('.tab-with-info .info-tip-text')
const steps = panel.locator('.prepare-steps ol > li')
const build = panel.locator('button.primary', { hasText: /company preferences|предпочтения компаний/ })
const hint = panel.locator('.blocked-hint')
const prepare = panel.locator('.prepare-steps')
const counter = prepare.locator('.prepare-count').first()

try {
  await ui.open('Companies')

  // ---- tooltip: on the (i) icon only, by mouse and by keyboard ----
  check(!(await tip.isVisible()), 'tooltip hidden by default')
  await tab.hover()
  await page.waitForTimeout(400)
  check(!(await tip.isVisible()), 'hovering the tab label does not show the tooltip')
  await infoButton.hover()
  await tip.waitFor({ state: 'visible' })
  check((await tip.innerText()).includes('Fill Basic Information'), 'tooltip on the icon explains the steps')
  check((await infoButton.getAttribute('aria-label')) === 'About “Preferences”', 'icon has an accessible name')
  await page.waitForTimeout(400) // the tooltip fades in
  await shot(page, '01-tooltip-hover')
  await page.mouse.move(5, 700)
  await tip.waitFor({ state: 'hidden' })
  await page.locator('#companies-tab-list').focus()
  await page.keyboard.press('ArrowRight') // keyboard: moves to and opens Preferences
  await page.waitForTimeout(300)
  check(!(await tip.isVisible()), 'focusing the tab does not show the tooltip')
  await page.keyboard.press('Tab') // the icon is the next stop
  await tip.waitFor({ state: 'visible' })
  check(true, 'tooltip on keyboard focus of the icon')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await tip.waitFor({ state: 'hidden' })

  // ---- nothing yet: fill, then rate ----
  check(await build.isDisabled(), 'build disabled without data')
  check((await hint.innerText()).includes('No company has basic information yet'), 'hint: no basic information yet')
  check(
    (await steps.allInnerTexts()).map((x) => x.trim().replace(/\s*Open the company list$/, '')).join('|') ===
      [
        'Go to the company list.',
        'Rate the companies with stars to show your interest in them.',
        'Select the companies whose information needs to be filled in.',
        'Click “Fill Basic Information”.'
      ].join('|'),
    'four numbered steps, apart from the warning'
  )
  check((await counter.innerText()) === 'No companies saved yet.', '7.15: no companies yet')
  check(
    (await prepare.innerText()).includes('both your star rating and its basic information'),
    '7.15: explains that both a rating and basic information are needed'
  )
  await shot(page, '02-hint-fill')

  const ids = await page.evaluate(async () => {
    const api = (window as unknown as { api: Api }).api
    const list = [...(await api.companies.add('Acme Tracing')), ...(await api.companies.add('Beta Metrics'))]
    const ids = [...new Set(list.map((c) => c.id))]
    await api.companyInfo.fill(ids, null, null, false)
    return ids
  })
  await hint.filter({ hasText: '2 companies already have basic information' }).waitFor()
  check(await build.isDisabled(), 'still disabled after the fill, without ratings')
  check(!(await hint.innerText()).includes('Fill Basic Information'), 'hint no longer asks to repeat the fill')
  check(
    (await counter.innerText()).startsWith('Unrated companies: 2.') &&
      (await counter.innerText()).includes('take no part in building preferences'),
    `7.15: unrated counter (${await counter.innerText()})`
  )
  await shot(page, '03-hint-rate')

  // ---- the link opens the list ----
  check((await hint.isVisible()) && (await steps.count()) === 4, 'warning and steps visible together')
  await panel.locator('.prepare-steps button.link', { hasText: 'Open the company list' }).click()
  check(await page.locator('#companies-panel-list').isVisible(), 'link opens the company list')

  // ---- company card: star scale tooltip, edit button, queue shared with the list checkbox ----
  const list = page.locator('#companies-panel-list')
  await list.locator('button.company-name', { hasText: 'Acme Tracing' }).click()
  const card = list.locator('.company-card')
  check((await card.locator('.scale-lines').isVisible()) === false, 'card: star scale not shown permanently')
  await card.locator('.label-with-info .field-info button').hover()
  await card.locator('.label-with-info .info-tip-text').waitFor({ state: 'visible' })
  check(
    (await card.locator('.label-with-info .info-tip-text').innerText()).includes('4 — very interested'),
    'card: star scale in the tooltip of My interest'
  )
  await page.mouse.move(5, 700)
  check(
    (await card.locator('button:not(.link)', { hasText: 'Edit basic information' }).count()) === 1,
    'card: Edit basic information is a button'
  )
  const acmeBox = list.locator('tr', { hasText: 'Acme Tracing' }).locator('input[type="checkbox"]')
  await card.locator('button', { hasText: 'Queue basic info' }).click()
  check(await acmeBox.isChecked(), 'queue button ticks the list checkbox')
  await card.locator('button', { hasText: 'Remove from queue' }).focus()
  await page.keyboard.press('Enter')
  check(!(await acmeBox.isChecked()), 'remove from queue (keyboard) unticks it')
  await list.locator('thead input[type="checkbox"]').check()
  check((await card.locator('button', { hasText: 'Remove from queue' }).count()) === 1, 'select all shows in the card')
  await list.locator('thead input[type="checkbox"]').uncheck()
  check((await card.locator('button', { hasText: 'Queue basic info' }).count()) === 1, 'unselect all shows in card')
  await shot(page, '03b-card')
  await tab.click()

  await page.evaluate(async (ids) => {
    const api = (window as unknown as { api: Api }).api
    await api.companies.setRating(ids[0], 4)
    await api.companies.setRating(ids[1], 2)
  }, ids)
  await hint.waitFor({ state: 'detached' })
  check(await build.isEnabled(), 'build enabled after rating')
  // ---- 7.15: the hint stays, as advice on the other companies ----
  check((await steps.count()) === 4, '7.15: the four steps stay when the build is available')
  check(
    (await prepare.locator('h4').innerText()) === 'To build from more companies' &&
      !(await prepare.innerText()).toLowerCase().includes('disabled'),
    '7.15: the title speaks of more companies, not of a blocked button'
  )
  check(
    (await prepare.evaluate((el) => el.closest('.error') === null)) && (await hint.count()) === 0,
    '7.15: not shown as an error'
  )
  check((await counter.innerText()) === 'All companies are rated.', '7.15: all rated')

  // A third company, rated without basic information; the counter ignores the list filter.
  const gamma = await page.evaluate(async () => {
    const api = (window as unknown as { api: Api }).api
    const list = await api.companies.add('Gamma Unrated')
    const id = list.find((c) => c.name === 'Gamma Unrated')!.id
    const fourth = (await api.companies.add('Delta Rated')).find((c) => c.name === 'Delta Rated')!.id
    await api.companies.setRating(fourth, 3)
    return id
  })
  await counter.filter({ hasText: 'Unrated companies: 1.' }).waitFor()
  check(true, '7.15: the counter updates after a new company')
  check(
    (await prepare.innerText()).includes('Rated but without basic information: 1.'),
    '7.15: a rated company without basic information is counted apart'
  )
  await page.locator('#companies-tab-list').click()
  await page.locator('#companies-panel-list input.search-input').fill('Acme')
  await tab.click()
  check(
    (await counter.innerText()).startsWith('Unrated companies: 1.'),
    '7.15: the list filter does not change the count'
  )
  await page.locator('#companies-tab-list').click()
  await page.locator('#companies-panel-list input.search-input').fill('')
  await tab.click()
  await page.evaluate(async (id) => {
    const api = (window as unknown as { api: Api }).api
    await api.companies.setRating(id, 4)
  }, gamma)
  await counter.filter({ hasText: 'All companies are rated.' }).waitFor()
  check(true, '7.15: the counter follows a rating change')
  await shot(page, '03c-available')

  // ---- Russian, compact window ----
  await page.evaluate(async (ids) => {
    const api = (window as unknown as { api: Api }).api
    await api.companies.setRating(ids[0], null)
    await api.companies.setRating(ids[1], null)
    for (const c of await (api.companies as unknown as { list(): Promise<{ id: number; name: string }[]> }).list())
      if (c.name === 'Gamma Unrated' || c.name === 'Delta Rated') await api.companies.setRating(c.id, null)
    await api.settings.setLanguage('ru')
  }, ids)
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Компании')
  await tab.click()
  await hint.waitFor()
  check((await hint.innerText()).includes('ни одна из них ещё не оценена звёздами'), 'RU: hint')
  check((await steps.nth(3).innerText()).includes('Нажмите «Заполнить базовую информацию».'), 'RU: steps')
  check((await counter.innerText()).startsWith('Неоценённых компаний: 4.'), 'RU: counter')
  await infoButton.hover()
  await tip.waitFor({ state: 'visible' })
  check((await tip.innerText()).includes('«Заполнить базовую информацию»'), 'RU: tooltip')
  const box = await tip.boundingBox()
  const width = await page.evaluate(() => window.innerWidth)
  check(box !== null && box.x >= 0 && box.x + box.width <= width, 'compact window: tooltip fits the window')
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
