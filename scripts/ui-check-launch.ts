/**
 * End-to-end check of Stages 4–5 in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * Fails with a message when something is wrong; screenshots go to out/ui-check-launch/ (ignored by git).
 *
 * Covers plan 4.6 and 4.7: no resume → Start search disabled with the link to About me, Jobs disabled without
 * jobs; resume saved → suggestions → explicit pick → the search dialog with a directed brief; the closed Direction
 * block shows the actual choice; every known company is listed and ticked; area rows stay on one line; Russian and
 * a compact window.
 *
 * Usage: npm run ui:check-launch
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-launch')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
const shot = (target: Page | Locator, name: string) => target.screenshot({ path: join(out, `${name}.png`) })

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const menu = (label: string) => page.locator('nav.sidebar ul button', { hasText: label })
const dialog = page.locator('dialog.launch-dialog[open]')
const block = (title: string) =>
  dialog.locator('details.launch-block').filter({ has: page.locator('summary', { hasText: title }) })

try {
  // ---- 4.7: no resume, no jobs ----
  await ui.open('Search')
  check(await page.locator('main button.primary.big').isDisabled(), 'Start search is disabled without a saved resume')
  const link = page.locator('main button.need-resume')
  check(await link.isVisible(), 'the "fill in your resume" link is shown')
  check(await menu('Jobs').isDisabled(), 'Jobs is disabled while there are no jobs')
  check((await menu('Jobs').getAttribute('title')) === 'No jobs yet', 'Jobs explains why it is disabled')
  await shot(page, '01-search-no-resume')

  // The link leads to the resume on About me; a typed resume is enough.
  await link.click()
  await page.locator('#profile-resume-card').waitFor()
  check(
    await page
      .locator('#profile-resume-card button')
      .first()
      .evaluate((el) => el === document.activeElement),
    'the link leads to the resume card and focuses its first action'
  )
  await page.locator('#profile-resume-card button', { hasText: 'Write the text instead' }).click()
  await page
    .locator('#profile-resume')
    .fill('Senior Frontend Engineer. React, TypeScript, complex tables and data visualization.')
  await page
    .locator('main button', { hasText: /^Save$/ })
    .first()
    .click()
  await page.waitForTimeout(400)

  // ---- 4.6: suggestions → explicit pick (no ratings) ----
  await page.locator('button', { hasText: 'Suggest areas from my experience' }).click()
  const suggestions = page.locator('fieldset.area-suggestions')
  await suggestions.waitFor({ timeout: 10_000 })
  const boxes = suggestions.locator('input[type=checkbox]')
  check((await boxes.count()) > 0 && (await boxes.count()) <= 5, 'up to five suggestions are shown')
  check(
    (await boxes.evaluateAll((els) => els.filter((e) => (e as HTMLInputElement).checked).length)) === 0,
    'suggestions start unticked'
  )
  await boxes.first().check()
  await suggestions.locator('button', { hasText: 'Add ticked (1)' }).click()
  await page.waitForTimeout(300)
  check((await page.locator('ul.interest-areas > li').count()) >= 1, 'the ticked suggestion is saved as an area')
  await shot(page, '02-about-me-area-picked')

  // Companies: one of each status, via the app's own IPC (as the Companies page does).
  await page.evaluate(async () => {
    const api = (
      window as unknown as {
        api: { companies: Record<string, (...a: unknown[]) => Promise<{ id: number; name: string }[]>> }
      }
    ).api
    for (const name of ['Acme', 'Beta Labs', 'Gamma', 'Delta', 'Epsilon With A Very Long Company Name That Wraps'])
      await api.companies.add(name)
    const list = await api.companies.list()
    const status: [string, string][] = [
      ['Acme', 'applied'],
      ['Beta Labs', 'interview'],
      ['Gamma', 'rejected'],
      ['Delta', 'excluded']
    ]
    for (const [n, st] of status) await api.companies.setListStatus(list.find((c) => c.name === n)!.id, st)
  })

  // ---- the dialog ----
  await ui.open('Search')
  check(
    !(await page.locator('main button.primary.big').isDisabled()),
    'Start search is enabled once the resume is saved'
  )
  await page.locator('main button.primary.big').click()
  await dialog.waitFor()
  check((await dialog.locator('.launch-cold').count()) === 0, 'no cold-start block: a picked area gives the direction')

  // Direction summary in the closed block.
  const dir = block('Direction')
  const summary = dir.locator('.launch-block-summary')
  check((await summary.innerText()).trim() === 'Automatic', 'closed Direction block: "Automatic"')
  await dir.locator('label', { hasText: 'My own direction' }).click()
  await dir.locator('textarea').fill('Observability products: tracing UIs')
  check(
    (await summary.innerText()).startsWith('My Own Direction (Custom): Observability'),
    'closed Direction block: own text'
  )
  await dir.locator('label', { hasText: 'Choose directions' }).click()
  check((await summary.innerText()).trim() === 'No directions chosen', 'closed Direction block: nothing picked')
  await dir.locator('button', { hasText: 'Suggest directions' }).click()
  const options = dir.locator('ul.launch-options input[type=checkbox]')
  await options.first().waitFor({ timeout: 10_000 })
  await options.nth(0).check()
  await options.nth(1).check()
  const lines = await summary.locator('.launch-dir-summary > span').allInnerTexts()
  check(lines.length === 2, 'closed Direction block: one line per picked direction')
  await dir.locator('summary').click() // close it
  await shot(dir, '03-direction-closed')

  // Every known company, all ticked by default; search keeps hidden marks; tick/untick all.
  const companies = block('Company blacklist')
  await companies.locator('summary').click()
  const rows = companies.locator('ul.launch-companies input[type=checkbox]')
  check((await rows.count()) === 5, 'all five known companies are listed, whatever their status')
  check(
    (await rows.evaluateAll((els) => els.every((e) => (e as HTMLInputElement).checked))) === true,
    'all companies start ticked'
  )
  for (const status of ['Applied', 'Interview', 'Rejected me', 'Excluded', 'Known'])
    check(
      (await companies.locator('ul.launch-companies', { hasText: status }).count()) === 1,
      `status "${status}" is shown`
    )
  const first = await rows.first().boundingBox()
  const name = await companies.locator('.launch-company-name').first().boundingBox()
  check(
    Boolean(first && name && first.x < name.x && first.x - (await companies.boundingBox())!.x < 40),
    'checkbox is left of the name, left-aligned'
  )
  await companies.locator('label', { hasText: 'Acme' }).locator('input').uncheck()
  await companies.locator('button', { hasText: /^Untick all$/ }).click()
  check((await companies.innerText()).includes('Excluded: 0 of 5'), 'untick all acts on the whole list')
  await companies.locator('button', { hasText: /^Tick all$/ }).click()
  check((await companies.innerText()).includes('Excluded: 5 of 5'), 'tick all acts on the whole list')
  await companies.locator('label', { hasText: 'Acme' }).locator('input').uncheck()
  await shot(companies, '04-companies')

  // Area rows: checkbox, name field and tag on one line, also with a long name.
  const areas = block('Interest areas')
  await areas.locator('summary').click()
  const row = areas.locator('.launch-area-row').first()
  await row
    .locator('input.launch-area-name')
    .fill('A very long interest area name that should scroll inside the field instead of wrapping the row')
  const parts = await Promise.all(
    ['input[type=checkbox]', 'input.launch-area-name', '.origin-tag'].map((s) => row.locator(s).boundingBox())
  )
  const mids = parts.map((b) => (b ? b.y + b.height / 2 : 0))
  check(Math.max(...mids) - Math.min(...mids) < 8, 'area row: checkbox, field and tag on one line')
  await shot(areas, '05-areas')

  // Check → brief.
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  const brief = dialog.locator('.launch-brief')
  await brief.waitFor()
  const text = await brief.innerText()
  check(text.includes('companies left out: 4 of 5'), 'brief: the unticked company is allowed, the others are left out')
  // Acme was not banned in the settings either: the unticking is an edit of this dialog (block badge), and the
  // footer lists only differences from the settings (the other companies left out).
  check(
    (await companies.locator('summary .badge.changed').innerText()).includes('1'),
    'the companies block marks the unticked company as changed for this run'
  )
  check(
    ((await dialog.locator('.launch-changes').textContent()) ?? '').includes('Known companies left out of this run: 2'),
    'the footer counts the companies newly left out'
  )
  await shot(dialog, '06-brief')
  check(await dialog.locator('button', { hasText: 'Start search' }).isVisible(), 'Start search appears after the check')

  // Cancel never saves: the companies keep their statuses.
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  await page.locator('dialog[open] button', { hasText: 'Discard' }).click()
  const statuses = await page.evaluate(async () =>
    (
      await (
        window as unknown as { api: { companies: { list(): Promise<{ name: string; status: string }[]> } } }
      ).api.companies.list()
    ).map((c) => `${c.name}:${c.status}`)
  )
  check(
    statuses.includes('Acme:applied') && statuses.includes('Gamma:rejected'),
    'cancel changes nothing in the database'
  )

  // ---- Russian, compact window ----
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Поиск')
  await page.locator('main button.primary.big').click()
  await dialog.waitFor()
  check(
    (await block('Направление').locator('.launch-block-summary').innerText()).trim() === 'Автоматический выбор',
    'RU: closed Direction block'
  )
  await block('Blacklist компаний').locator('summary').click()
  check(
    (await dialog.innerText()).includes('Отмеченные компании не будут участвовать в этом поиске'),
    'RU: companies explanation'
  )
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  check(scroll, 'compact window: no sideways page scroll')
  await shot(page, '07-ru-compact')
  // Keyboard: Escape on an untouched dialog closes it.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  check((await dialog.count()) === 0, 'Escape closes an unchanged dialog')
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
