/**
 * End-to-end check of plan 7.17 in the real app (demo mode: fake Codex, no plan usage, throwaway data):
 * - cold start: a red blocking box with the triangle sign on the left in the automatic mode, gone in a free search;
 * - an ambiguous company: "Needs clarification" in the list, the filter and the card, a check button per candidate
 *   (mouse and keyboard), the URL as its own link, the pick kept after a reload, completeness from stored data;
 * - the "Watching" mark next to the company name with its (i) explanation;
 * - Russian in a compact window.
 * Screenshots go to out/ui-check-clarify/ (ignored by git).
 *
 * Usage: npm run ui:check-clarify
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-clarify')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })

type Api = {
  profile: { saveResumeText(t: string): Promise<void> }
  companies: { add(name: string): Promise<{ id: number; name: string }[]> }
  companyInfo: { fill(ids: number[], m: null, e: null, u: boolean): Promise<unknown> }
  settings: { setLanguage(l: string): Promise<void> }
}

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

/** Adds a company and fills its basic information with the demo answer; returns its id. */
const addAndFill = (name: string) =>
  page.evaluate(async (name) => {
    const api = (window as unknown as { api: Api }).api
    const list = await api.companies.add(name)
    const id = list.find((c) => c.name === name)!.id
    await api.companyInfo.fill([id], null, null, false)
    return id
  }, name)

try {
  await page.evaluate(() =>
    (window as unknown as { api: Api }).api.profile.saveResumeText('Senior Frontend Engineer. React, TypeScript.')
  )
  await page.reload()
  await page.locator('nav.sidebar').waitFor()

  // ---- cold start ----
  await ui.open('Search')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  const dialog = page.locator('dialog.launch-dialog[open]')
  await dialog.waitFor()
  const cold = dialog.locator('.launch-cold')
  check(await cold.isVisible(), 'automatic mode without areas: the blocking box is shown')
  check(await cold.evaluate((el) => el.classList.contains('blocking-box')), 'it is a blocking (error) box')
  check((await cold.getAttribute('role')) === 'alert', 'announced as an alert')
  check(
    await cold.evaluate((el) => el.firstElementChild?.classList.contains('error-triangle') === true),
    'the triangle sign is on the left'
  )
  const colors = await cold.evaluate((el) => {
    const svg = el.querySelector('.error-triangle')!
    const paths = svg.querySelectorAll('path')
    return { triangle: paths[0].getAttribute('fill'), mark: paths[1].getAttribute('stroke') }
  })
  check(colors.triangle === '#c62828' && colors.mark === '#fff', 'red triangle with a white "!"')
  const coldText = await cold.innerText()
  check(
    coldText.includes('The search cannot start: it has no direction') && coldText.includes('interest area'),
    'says which step is missing'
  )
  const checkButton = dialog.locator('button.primary', { hasText: 'Check parameters' })
  check(await checkButton.isDisabled(), 'Check parameters is blocked')
  await shot(page, '01-cold-start')
  await cold.locator('button', { hasText: 'Switch to a free search' }).click()
  check((await cold.count()) === 0, 'free search: no blocking box')
  check(!(await checkButton.isDisabled()), 'free search: Check parameters available')
  await checkButton.click()
  await dialog.locator('.launch-brief').waitFor()
  await dialog.locator('button', { hasText: 'Start search' }).click()
  await page.locator('.search-status[data-state="finished"]').waitFor({ timeout: 20_000 })
  check(true, 'a free search runs without a direction')

  // ---- ambiguous company ----
  const id = await addAndFill('Ambig Co')
  await ui.open('Companies')
  const list = page.locator('#companies-panel-list')
  const row = list.locator(`tr[data-company-id="${id}"]`)
  await row.waitFor()
  check((await row.locator('.completeness-col .badge').innerText()).includes('Needs clarification'), 'list: badge')
  const filter = list.locator('.toolbar button', { hasText: 'Needs clarification (1)' })
  check(await filter.isVisible(), 'filter "Needs clarification (1)"')
  await filter.click()
  check((await list.locator('tbody tr.row').count()) === 1, 'the filter lists the one company')
  await row.locator('button.company-name').click()
  const card = list.locator('.company-card')
  // With the card open the completeness column is hidden: the state moves next to the name.
  const visibleBadge = row.locator('.badge.completeness:visible')
  check(
    (await visibleBadge.count()) === 1 && (await visibleBadge.innerText()).includes('Needs clarification'),
    'list with the card open: the state is still visible in the row'
  )
  check(
    (await card.locator('h4 .badge.completeness').innerText()).includes('Needs clarification'),
    'card: the same badge'
  )
  const box = card.locator('.clarify-box')
  const boxText = await box.innerText()
  check(
    boxText.includes('The name “Ambig Co” refers to several organisations. There is not enough context'),
    'explanation'
  )
  check(boxText.includes('Press the check mark next to the company you meant.'), 'instruction')
  const picks = box.locator('button.candidate-pick')
  check((await picks.count()) === 2, 'one check button per candidate')
  check(
    (await picks.first().getAttribute('aria-label')) === 'Choose this company: Ambig Co Analytics (DEMO)' &&
      (await picks.first().getAttribute('title')) === 'Choose this company',
    'accessible name and tooltip'
  )
  check((await box.locator('a.candidate-url').count()) === 2, 'each URL is a separate link')
  const pickBox = await picks.first().boundingBox()
  const nameBox = await box.locator('.candidate-text').first().boundingBox()
  check(!!pickBox && !!nameBox && pickBox.x < nameBox.x, 'the check button is left of the candidate')
  check((await box.innerText()).includes('This is the company') === false, 'no long "This is the company" label')
  await shot(page, '02-clarify')
  await box.screenshot({ path: join(out, '02b-clarify-box.png') })

  // Keyboard: check button → its URL link → the next check button; Enter picks.
  await picks.first().focus()
  await page.keyboard.press('Tab')
  check(
    await box
      .locator('a.candidate-url')
      .first()
      .evaluate((el) => el === document.activeElement),
    'Tab: from the check button to its URL'
  )
  await page.keyboard.press('Tab')
  check(await picks.nth(1).evaluate((el) => el === document.activeElement), 'Tab reaches the next check button')
  await page.keyboard.press('Enter')
  await card.locator('.chosen-identity').waitFor()
  check((await card.locator('.clarify-box').count()) === 0, 'after the pick: no clarification box')
  check((await card.locator('.chosen-identity').innerText()).includes('Ambig Co Foods (DEMO)'), 'the pick is shown')
  check((await card.locator('h4 .badge.completeness').innerText()).includes('Partial'), 'website only = Partial')
  check(
    (await card.locator('.facts dd').first().innerText()).includes('ambig-co-foods.demo.invalid'),
    'the picked website is the card website'
  )
  check((await card.innerText()).includes('ambig-co-analytics') === false, 'nothing of the other organisation')
  check(
    (await list.locator('.toolbar button', { hasText: 'Needs clarification' }).count()) === 1,
    'the current filter stays until left'
  )
  await shot(page, '03-picked')

  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Companies')
  await list.locator(`tr[data-company-id="${id}"] button.company-name`).click()
  check(
    (await card.locator('.chosen-identity').innerText()).includes('Ambig Co Foods (DEMO)'),
    'the pick is kept after a reload'
  )
  check(
    (await list.locator('.toolbar button', { hasText: 'Needs clarification' }).count()) === 0,
    'no clarification filter when nothing needs it'
  )

  // ---- watching mark ----
  const watched = list.locator('tbody tr.row', { hasText: 'Spanlytics' })
  const mark = watched.locator('.watch-mark')
  check((await mark.count()) === 1, 'the watched company has the mark')
  const nameRect = await watched.locator('button.company-name').boundingBox()
  const markRect = await mark.boundingBox()
  const right = !!nameRect && !!markRect && markRect.x > nameRect.x + nameRect.width - 1
  const below = !!nameRect && !!markRect && markRect.y >= nameRect.y + nameRect.height - 1
  check(right || below, `the mark is right of the name or under it (${right ? 'right' : 'under'})`)
  await mark.locator('button').focus()
  const tip = mark.locator('[role=tooltip]')
  check(await tip.isVisible(), 'keyboard focus shows the explanation')
  check(
    (await tip.innerText()).includes(
      'The company is marked as interesting, but no jobs were found there. They may appear in the future, but nothing confirms that.'
    ),
    'explanation text'
  )
  const tipBox = await tip.boundingBox()
  check(
    !!tipBox && tipBox.width <= 300 && tipBox.height > 40,
    `explanation wraps, at most 300px wide (${tipBox?.width}px)`
  )
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(out, '04-watching.png') })

  // ---- Russian, compact window ----
  await page.evaluate(() => (window as unknown as { api: Api }).api.settings.setLanguage('ru'))
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  const id2 = await addAndFill('Ambig Two With A Rather Long Name')
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Компании')
  await list.locator('.toolbar button', { hasText: 'Нужно уточнение (1)' }).click()
  await list.locator(`tr[data-company-id="${id2}"] button.company-name`).click()
  const ru = await card.locator('.clarify-box').innerText()
  check(ru.includes('относится к нескольким организациям') && ru.includes('Нажмите галочку'), 'RU: clarify texts')
  check(
    (await card.locator('button.candidate-pick').first().getAttribute('title')) === 'Выбрать эту компанию',
    'RU: tooltip'
  )
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  await card.locator('.clarify-box').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(out, '05-ru-compact.png') })
  await list.locator('.toolbar button', { hasText: /^Все/ }).click()
  await list.locator('tbody tr.row', { hasText: 'Spanlytics' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(out, '06-ru-compact-watch.png') })
} finally {
  await ui.close()
}

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
