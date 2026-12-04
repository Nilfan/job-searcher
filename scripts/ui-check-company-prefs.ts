/**
 * Check of plan 7.13 in the real app (demo mode: fake Codex, no plan usage, throwaway data). Companies →
 * Preferences: the tab's tooltip on hover and on keyboard focus, and the red hint next to the disabled "Build
 * company preferences", which follows the actual reason: fill basic information → rate the companies → enabled.
 * Then Russian in a compact window. Screenshots go to out/ui-check-company-prefs/ (ignored by git).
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
const tip = page.locator('#companies-tip-preferences')
const build = panel.locator('button.primary', { hasText: /company preferences|предпочтения компаний/ })
const hint = panel.locator('.blocked-hint')

try {
  await ui.open('Companies')

  // ---- tooltip: mouse, then keyboard ----
  check(!(await tip.isVisible()), 'tooltip hidden by default')
  await tab.hover()
  await tip.waitFor({ state: 'visible' })
  check((await tip.innerText()).includes('Fill Basic Information'), 'tooltip on hover explains the steps')
  await page.waitForTimeout(400) // the tooltip fades in
  await shot(page, '01-tooltip-hover')
  await page.mouse.move(5, 700)
  await tip.waitFor({ state: 'hidden' })
  await page.locator('#companies-tab-list').focus()
  await page.keyboard.press('ArrowRight') // keyboard: moves to and opens Preferences
  await tip.waitFor({ state: 'visible' })
  check(true, 'tooltip on keyboard focus')
  check((await tab.getAttribute('aria-describedby')) === 'companies-tip-preferences', 'tab is described by the tooltip')
  // Focus leaves the tab; then a mouse click on it must not leave the tooltip open.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await tip.waitFor({ state: 'hidden' })
  await tab.click()
  await page.mouse.move(5, 700)
  check(
    await tip.waitFor({ state: 'hidden', timeout: 2000 }).then(
      () => true,
      () => false
    ),
    'tooltip does not stay open after a click'
  )

  // ---- nothing yet: fill, then rate ----
  check(await build.isDisabled(), 'build disabled without data')
  check((await hint.innerText()).includes('click “Fill Basic Information”'), 'hint: fill basic information first')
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
  await shot(page, '03-hint-rate')

  // ---- the link opens the list ----
  await hint.locator('button.link', { hasText: 'Open the company list' }).click()
  check(await page.locator('#companies-panel-list').isVisible(), 'link opens the company list')
  await tab.click()

  await page.evaluate(async (ids) => {
    const api = (window as unknown as { api: Api }).api
    await api.companies.setRating(ids[0], 4)
    await api.companies.setRating(ids[1], 2)
  }, ids)
  await hint.waitFor({ state: 'detached' })
  check(await build.isEnabled(), 'build enabled after rating')

  // ---- Russian, compact window ----
  await page.evaluate(async (ids) => {
    const api = (window as unknown as { api: Api }).api
    await api.companies.setRating(ids[0], null)
    await api.companies.setRating(ids[1], null)
    await api.settings.setLanguage('ru')
  }, ids)
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Компании')
  await tab.click()
  await hint.waitFor()
  check((await hint.innerText()).includes('Поставьте им оценки звёздами'), 'RU: hint')
  await tab.hover()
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
