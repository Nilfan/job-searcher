/**
 * End-to-end check of plan 7.16 on "About me & resume" in the real app (demo mode: fake rates, no network,
 * throwaway data). Currency options with code and name (EN/RU), the approximate USD/EUR hint for other currencies
 * (not for USD/EUR, not for an empty amount), the amount kept as typed and saved, the offline and stale states,
 * Russian in a compact window. Screenshots go to out/ui-check-currency/ (ignored by git).
 *
 * Usage: npm run ui:check-currency
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp, type UiApp } from './ui/app'

const out = resolve('out/ui-check-currency')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

let dataDir: string | undefined
/** Every run uses one data folder; the cached rates are removed so each run sees its own rates mode. */
async function start(
  rates: 'ok' | 'offline' | 'stale',
  size = { width: 1280, height: 820 },
  section = 'About me & resume'
): Promise<UiApp> {
  process.env.JOB_SEARCHER_DEMO_RATES = rates
  if (dataDir) rmSync(join(dataDir, 'exchange-rates.json'), { force: true })
  const ui = await openApp({ ...size, dataDir, keepData: true })
  dataDir = ui.dataDir
  await ui.open(section)
  const toggle = ui.page.locator('#profile-block-wishes .collapsible-toggle')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  return ui
}

const errors: string[] = []
let ui = await start('ok')
let page = ui.page
page.on('pageerror', (e) => errors.push(e.message))
const salary = () => page.locator('#profile-salary')
const currency = () => page.locator('#profile-currency')
const hint = () => page.locator('#profile-salary-approx')

try {
  const options = await currency().locator('option').allInnerTexts()
  check(options.length === 30, `30 currencies (${options.length})`)
  const codes = options.map((o) => o.slice(0, 3))
  check(JSON.stringify(codes) === JSON.stringify([...codes].sort()), 'options sorted by code')
  for (const label of [
    'USD — US Dollar',
    'EUR — Euro',
    'THB — Thai Baht',
    'RUB — Russian Ruble',
    'BYN — Belarusian Ruble'
  ])
    check(options.includes(label), `option "${label}"`)
  for (const code of ['JPY', 'KRW'])
    check(
      options.some((o) => o.startsWith(`${code} — `)),
      `option ${code}`
    )

  await currency().selectOption('EUR')
  await salary().fill('90000')
  check((await hint().count()) === 0, 'EUR: no hint')
  await currency().selectOption('USD')
  check((await hint().count()) === 0, 'USD: no hint')

  await currency().selectOption('RUB')
  await salary().fill('')
  check((await hint().count()) === 0, 'empty amount: no hint')
  await salary().fill('5000000')
  const text = await hint().innerText()
  check(/Approximately ≈ [\d,]+ USD · ≈ [\d,]+ EUR per year/.test(text), `RUB hint: ${text}`)
  check(text.includes('Demo rates (not real)'), 'hint names the source')
  check(/Rate of \d/.test(text), 'hint shows the rate date')
  // Demo table: 1 USD = 83 RUB, 0.92 EUR → 5,000,000 RUB ≈ 60,200 USD ≈ 55,400 EUR (3 significant digits).
  check(text.includes('60,200 USD') && text.includes('55,400 EUR'), 'one table for both amounts, rounded')
  check(
    (await salary().getAttribute('aria-describedby'))?.includes('profile-salary-approx') === true,
    'salary field is described by the hint'
  )
  await salary().fill('5000001')
  check((await hint().innerText()).includes('60,200 USD'), 'hint follows the amount')
  await currency().selectOption('THB')
  check((await hint().innerText()).includes('USD'), 'hint follows the currency')
  check((await salary().inputValue()) === '5000001', 'the typed amount stays as is')
  await shot(page, '01-thb-hint')

  await page.locator('.save-bar button', { hasText: 'Save' }).click()
  await page.locator('.save-bar .save-status', { hasText: 'Saved' }).waitFor()
  const saved = await page.evaluate(() =>
    (window as unknown as { api: { profile: { get(): Promise<{ preferences: unknown }> } } }).api.profile.get()
  )
  check(
    JSON.stringify(saved.preferences).includes('"minSalary":5000001') &&
      JSON.stringify(saved.preferences).includes('"currency":"THB"'),
    'saved: the amount and THB, not a converted value'
  )
  await ui.close()

  // ---- no network: a clear state, saving still works ----
  ui = await start('offline')
  page = ui.page
  check((await currency().inputValue()) === 'THB', 'reopened: THB kept')
  const offline = await hint().innerText()
  check(offline.includes('Exchange rate unavailable') && !offline.includes('≈'), `offline: ${offline}`)
  check((await hint().locator('button', { hasText: 'Try again' }).count()) === 1, 'offline: retry button')
  await salary().fill('4000000')
  await page.locator('.save-bar button', { hasText: 'Save' }).click()
  await page.locator('.save-bar .save-status', { hasText: 'Saved' }).waitFor()
  check(true, 'offline: saving works')
  await shot(page, '02-offline')
  await ui.close()

  // ---- stale rates: date shown, nothing converted ----
  ui = await start('stale')
  page = ui.page
  const stale = await hint().innerText()
  check(stale.includes('outdated') && !stale.includes('≈'), `stale: ${stale}`)
  await shot(page, '03-stale')

  // ---- Russian, compact window ----
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.close()
  ui = await start('ok', { width: 900, height: 640 }, 'Обо мне и резюме')
  page = ui.page
  const ru = await currency().locator('option').allInnerTexts()
  for (const label of ['USD — Доллар США', 'EUR — Евро', 'THB — Тайский бат'])
    check(ru.includes(label), `RU option "${label}"`)
  await currency().selectOption('BYN')
  await salary().fill('120000')
  const ruHint = await hint().innerText()
  check(/Примерно ≈ [\d\s ]+ USD · ≈ [\d\s ]+ EUR в год/.test(ruHint), `RU hint: ${ruHint}`)
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  const box = await currency().boundingBox()
  const main = await page.locator('main').boundingBox()
  check(!!box && !!main && box.x + box.width <= main.x + main.width, 'compact window: the select fits')
  await shot(page, '04-ru-compact')
} finally {
  await ui.close()
  if (dataDir) rmSync(dataDir, { recursive: true, force: true })
}

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
