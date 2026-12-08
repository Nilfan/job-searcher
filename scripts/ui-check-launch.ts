/**
 * End-to-end check of Stages 4–5 in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * Fails with a message when something is wrong; screenshots go to out/ui-check-launch/ (ignored by git).
 *
 * Covers plan 4.6 and 4.7: no resume → Start search disabled with the link to About me, Jobs available without (plan 4.8; was disabled in 4.7) without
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
  // Plan 7.11: a link-style action with an arrow; the arrow is hidden from screen readers.
  check(
    (await link.innerText()).includes('Go to “About me & resume” and fill in your resume to unlock the search'),
    'link text names the page and the reason'
  )
  check((await link.locator('[aria-hidden=true]').innerText()).trim() === '→', 'the arrow is shown and aria-hidden')
  const box = await link.boundingBox()
  const main = await link.locator('xpath=..').boundingBox()
  check(
    Boolean(box && main && box.width > main.width * 0.9 && box.height >= 40),
    `a long full-width button (${Math.round(box?.width ?? 0)} of ${Math.round(main?.width ?? 0)} px)`
  )
  check(!(await link.evaluate((el) => el.classList.contains('link'))), 'a button, not a link')
  // Plan 4.8 replaces the lock of 4.7: Jobs is available without jobs (the first one can be added by URL there).
  check(!(await menu('Jobs').isDisabled()), 'Jobs is available while there are no jobs (plan 4.8)')
  check((await menu('Jobs').getAttribute('title')) === null, 'Jobs has no "No jobs yet" hint')
  await shot(page, '01-search-no-resume')

  // The link leads to the resume on About me (opened with the keyboard); a typed resume is enough.
  await link.focus()
  await shot(page, '01b-search-link-focused')
  await page.keyboard.press('Enter')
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
  check(
    (await page.locator('#profile-block-resume .collapsible-toggle').getAttribute('aria-expanded')) === 'true',
    'the link opened the resume block'
  )
  await ui.open('Search')
  check((await link.count()) === 0, 'after saving a resume the link is gone')
  check(!(await page.locator('main button.primary.big').isDisabled()), 'and Start search is enabled')
  await ui.open('About me & resume')

  // ---- 4.6 / 7.10: suggestions → one "Add to interests" per suggestion (no ratings) ----
  await page.locator('#profile-block-areas .collapsible-toggle').click()
  await page.locator('button', { hasText: 'Suggest areas from my experience' }).click()
  const suggestions = page.locator('section.area-suggestions')
  await suggestions.waitFor({ timeout: 10_000 })
  const adds = suggestions.locator('button', { hasText: 'Add to interests' })
  const offered = await adds.count()
  check(offered > 0 && offered <= 5, 'up to five suggestions are shown, each with its own Add button')
  check((await suggestions.locator('input[type=checkbox]').count()) === 0, 'suggestions have no checkboxes')
  await adds.first().click()
  await suggestions.locator('.badge', { hasText: 'Added' }).first().waitFor()
  check(
    (await page.locator('#profile-block-areas .collapsible-body > ul.interest-areas > li').count()) === 1,
    'only the one suggestion is saved as an area'
  )
  check((await adds.count()) === offered - 1, 'the added suggestion is marked added and cannot be added twice')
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

  // ---- 7.11: Check → a separate brief dialog ----
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  const briefDialog = page.locator('dialog.launch-brief-dialog[open]')
  await briefDialog.waitFor()
  check(
    (await page.locator('dialog.launch-dialog[open]:not(.launch-brief-dialog)').count()) === 0,
    'the parameters dialog is closed while the brief is shown'
  )
  const text = await briefDialog.locator('.launch-brief').innerText()
  check(/Companies left out:\s*4 of 5/.test(text), 'brief: the unticked company is allowed, the others are left out')
  check(
    text.includes('Resume:') && text.includes('Target roles:') && text.includes('AI account and model:'),
    'brief: resume, roles and model rows'
  )
  const footer = await briefDialog.locator('.launch-foot .toolbar button').allInnerTexts()
  check(
    JSON.stringify(footer) === JSON.stringify(['Cancel', 'Back', 'Start search']),
    `brief buttons in order: ${footer.join(' → ')}`
  )
  check((await briefDialog.locator('button', { hasText: 'Reset all' }).count()) === 0, 'no Reset all in the brief')
  check(
    await briefDialog.locator('button', { hasText: 'Start search' }).evaluate((el) => el === document.activeElement),
    'focus moves to Start search in the brief'
  )
  await shot(page, '06-brief')

  // Back keeps the whole draft, without asking; an edit then needs a new check.
  await briefDialog.locator('button', { hasText: 'Back' }).click()
  const params = page.locator('dialog.launch-dialog[open]:not(.launch-brief-dialog)')
  await params.waitFor()
  check(
    (await page.locator('dialog[open]').count()) === 1,
    'Back: only the parameters dialog is open, no discard question'
  )
  check(
    (await companies.locator('summary .badge.changed').innerText()).includes('1'),
    'Back keeps the draft: the companies block still marks the unticked company'
  )
  check(
    ((await dialog.locator('.launch-changes').textContent()) ?? '').includes('Known companies left out of this run: 2'),
    'the footer counts the companies newly left out'
  )
  // Resume required (7.11): no checkbox; an empty text blocks the check with an error at the field.
  const resume = block('Resume')
  await resume.locator('summary').click()
  check((await resume.locator('input[type=checkbox]').count()) === 0, 'no "use the resume" checkbox')
  const resumeText = await resume.locator('textarea').inputValue()
  await resume.locator('textarea').fill('   ')
  check(
    await dialog.locator('button', { hasText: 'Check parameters' }).isDisabled(),
    'an empty resume text disables the check'
  )
  check(await resume.locator('#launch-resume-error').isVisible(), 'the empty resume shows an error at the field')
  await resume.locator('textarea').fill(resumeText)
  // Placeholders (7.11).
  check(
    (await companies.locator('#launch-exclude-name').getAttribute('placeholder')) === 'Enter a name',
    'blacklist field: "Enter a name"'
  )
  const compPrefs = block('Company preferences')
  await compPrefs.locator('summary').click()
  check(
    (await compPrefs.locator('.toolbar input').first().getAttribute('placeholder')) === 'Enter a preference',
    'preference field: "Enter a preference"'
  )
  // Radio buttons line up with the first line of their labels (measured with the block open).
  await dir.evaluate((el) => ((el as HTMLDetailsElement).open = true))
  await shot(dir, '06b-direction-radios')
  const radios = await dir.locator('.launch-modes label').evaluateAll((labels) =>
    labels.map((l) => {
      const r = l.querySelector('input')!.getBoundingClientRect()
      const b = l.querySelector('b')!.getBoundingClientRect()
      return { dy: Math.abs(r.top + r.height / 2 - (b.top + b.height / 2)), gap: b.left - r.right }
    })
  )
  check(
    radios.every((r) => r.dy < 3),
    `radios centred on the first line (${radios.map((r) => r.dy.toFixed(1)).join(', ')})`
  )
  check(new Set(radios.map((r) => Math.round(r.gap))).size === 1, 'the same gap between every radio and its label')
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  await briefDialog.waitFor()
  check(true, 'after an edit, Check parameters leads to a new brief')

  // Cancel in the brief: asks before dropping the edits, never starts, never saves.
  await briefDialog.locator('button', { hasText: 'Cancel' }).click()
  await page.locator('dialog[open] button', { hasText: 'Discard' }).click()
  await page.waitForTimeout(200)
  check((await page.locator('dialog[open]').count()) === 0, 'Cancel + Discard closes the preparation')
  check(
    await page.locator('main button.primary.big').evaluate((el) => el === document.activeElement),
    'focus returns to the Start search button of the page'
  )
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
