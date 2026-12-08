/**
 * Plan 4.8 in the real app (demo mode: fake model, no plan usage, throwaway data).
 *
 * Jobs is available with an empty database; "Job URL" + "Add with AI" is the first toolbar action. Empty input, text
 * and other schemes are refused before any dialog; a correct link opens the dialog without a model call, with the
 * account → model → effort picker. Without a resume the dialog names it and links to About me. Then: the first job
 * is added and opened; a list page and an unavailable page add nothing and keep the link; the same link again updates
 * the job (stars kept, no copy); a rule mismatch is reported. The status filter is one dropdown with counts per tab,
 * zero counts shown, updated without a restart and not reset by itself. EN/RU labels, keyboard, compact window.
 *
 * Addendum: the dialog closes once the task is accepted; the badge shows it (navigation keeps it, Stop); warnings
 * and errors gather in the notification center, oldest first, kept after successes and a reload; Close/Escape fold
 * it. The Ashby route through the official API (demo stand-in): added from API text; an unlisted posting explained.
 *
 * Dismissing one entry (×): only it goes, order and counter follow, it does not come back, the last one leaves the
 * empty state, a running task is untouched; keyboard and focus.
 *
 * Usage: npm run ui:check-job-import
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-job-import')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

const ui = await openApp({ width: 900, height: 640 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && !m.text().includes('E:') && errors.push(m.text()))
const settle = () => page.waitForTimeout(400)
const until = async (cond: () => Promise<boolean>, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) if (await cond()) return true
  return cond()
}
const api = <T>(fn: string, ...args: unknown[]) =>
  page.evaluate(
    async ([path, a]) => {
      const parts = (path as string).split('.')
      let target: unknown = (window as unknown as { api: unknown }).api
      for (const p of parts.slice(0, -1)) target = (target as Record<string, unknown>)[p]
      return (target as Record<string, (...x: unknown[]) => Promise<unknown>>)[parts.at(-1)!](...(a as unknown[]))
    },
    [fn, args] as const
  ) as Promise<T>
const shot = (name: string) => page.screenshot({ path: join(out, `${name}.png`) })

const panel = page.locator('[role=tabpanel][id*=found]')
const form = panel.locator('form.add-job-url')
const input = form.locator('input')
const addButton = form.locator('button[type=submit]')
const dialog = page.locator('dialog.job-import-dialog[open]')
const filter = panel.locator('.status-filter select')

/** Types a link and submits it with Enter (keyboard). */
async function submit(url: string) {
  await input.fill(url)
  await input.press('Enter')
  await settle()
}

const badge = page.locator('button.running-badge')
const center = page.locator('section.notice-center')
const notices = center.locator('li.notice')
/** The demo adapter answers after 1.5 s; the import is over when the badge no longer shows a running task. */
const importDone = () => until(async () => !(await page.locator('button.running-badge .spinner').count()), 15_000)

/** Adds a link through the dialog: the dialog must close as soon as the task is accepted. */
async function addThroughDialog(url: string) {
  await submit(url)
  await dialog.waitFor()
  await dialog.locator('button.primary').click()
  await until(async () => (await dialog.count()) === 0, 3000)
}

try {
  // ---- empty database ----
  const jobsItem = page.locator('nav.sidebar ul button', { hasText: 'Jobs' })
  check(!(await jobsItem.isDisabled()), 'empty database: Jobs is available')
  await ui.open('Jobs')
  await settle()
  const toolbar = panel.locator('.jobs-toolbar')
  check(
    (await toolbar
      .locator('> *')
      .first()
      .evaluate((el) => el.className)) === 'add-job-url',
    'URL form is first'
  )
  check((await form.locator('label span').innerText()) === 'Job URL', 'labelled "Job URL"')
  check((await addButton.innerText()) === 'Add with AI', 'button "Add with AI"')
  check(await panel.locator('p.muted', { hasText: 'Add one by its link above' }).isVisible(), 'empty-state hint')
  await shot('01-empty')

  // ---- bad input: refused here, no dialog, no model call ----
  for (const [value, text] of [
    ['', 'Paste the link'],
    ['Senior Frontend Engineer at Example', 'not a full link'],
    ['ftp://jobs.example.com/1', 'Only http://']
  ] as const) {
    await submit(value)
    check((await dialog.count()) === 0, `"${value || '(empty)'}": no dialog`)
    check((await form.locator('small.error').innerText()).includes(text), `"${value || '(empty)'}": explained`)
    check((await input.getAttribute('aria-invalid')) === 'true', `"${value || '(empty)'}": field marked invalid`)
  }
  await shot('02-bad-url')
  check((await api<unknown[]>('jobs.list')).length === 0, 'nothing saved for bad input')

  // ---- profile not ready: no resume ----
  await submit('https://jobs.demo.example/role-1')
  await dialog.waitFor()
  check(await dialog.locator('text=The model will open this link').isVisible(), 'dialog explains the task')
  check((await dialog.locator('select').count()) === 3, 'account → model → effort picker')
  check(await dialog.locator('text=needs your resume').isVisible(), 'missing resume is named')
  check(await dialog.locator('button.primary').isDisabled(), 'Add disabled without a resume')
  await shot('03-dialog-no-resume')
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  check((await input.inputValue()) === 'https://jobs.demo.example/role-1', 'cancel keeps the link')

  await api('profile.saveResumeText', 'Senior Frontend Engineer, React, TypeScript')
  await settle()

  // ---- first job: the dialog closes at once, the badge shows the check ----
  const t0 = Date.now()
  await addThroughDialog('https://jobs.demo.example/role-1')
  check((await dialog.count()) === 0 && Date.now() - t0 < 1400, 'dialog closed before the model answered')
  check(await badge.locator('text=Checking job URL').isVisible(), 'badge: "Checking job URL"')
  check(await badge.locator('text=https://jobs.demo.example/role-1').isVisible(), 'badge shows the link')
  await shot('04-running')
  // Moving around while it runs keeps the badge.
  await ui.open('Companies')
  await settle()
  check(await badge.locator('text=Checking job URL').isVisible(), 'navigation keeps the running state')
  await ui.open('Jobs')
  await importDone()
  check(await page.locator('[role=tab]', { hasText: 'Found jobs (1)' }).isVisible(), 'job added, tab counter updated')
  check((await input.inputValue()) === '', 'the field is free after a saved job')
  check((await badge.count()) === 0, 'a clean success adds no notification (badge gone)')
  check((await panel.locator('tr.row .badge', { hasText: 'added by URL' }).count()) === 1, 'row marked "added by URL"')

  // ---- nothing to add: warnings accumulate in the center, oldest first ----
  for (const url of ['https://demo.example/careers', 'https://unavailable.demo.example/1']) {
    await addThroughDialog(url)
    await importDone()
    check((await input.inputValue()) === url, `${url}: link kept for a retry`)
  }
  check((await api<unknown[]>('jobs.list')).length === 1, 'list and unavailable page: nothing saved')
  check((await badge.locator('.notice-count').innerText()) === '2', 'badge stays with 2 notifications')
  await badge.click()
  await center.waitFor()
  check((await notices.count()) === 2, 'center lists 2 entries')
  check(
    (await notices.nth(0).innerText()).includes('demo.example/careers') &&
      (await notices.nth(1).innerText()).includes('unavailable.demo.example'),
    'oldest first'
  )
  check(await notices.nth(0).locator('text=no single job posting').isVisible(), 'not a posting: explained')
  check(await notices.nth(1).locator('text=could not be read').isVisible(), 'unavailable: explained')
  check(await notices.nth(1).locator('text=does not mean the job is closed').isVisible(), 'not called closed')
  check(await notices.nth(0).locator('text=Adding a job by URL').isVisible(), 'task title shown')
  check(await notices.nth(0).locator('.badge', { hasText: 'Warning' }).isVisible(), 'type shown')
  await shot('05-center')
  await center.locator('button', { hasText: 'Close' }).click()
  check((await center.count()) === 0, 'Close folds the center')
  await badge.click()
  check((await notices.count()) === 2, 'reopened: the same list')
  await page.keyboard.press('Escape')
  check((await center.count()) === 0, 'Escape folds it too')

  // ---- the same link again: update, feedback kept ----
  const [job] = await api<{ id: number }[]>('jobs.list')
  await api('jobs.setRating', job.id, 4)
  await submit('https://jobs.demo.example/role-1')
  await dialog.waitFor()
  check(await dialog.locator('text=already saved').isVisible(), 'a saved link is recognised before the call')
  check((await dialog.locator('button.primary').innerText()) === 'Update with AI', 'the action says it updates')
  await dialog.locator('button.primary').click()
  await importDone()
  const after = await api<{ id: number; rating: number | null }[]>('jobs.list')
  check(after.length === 1 && after[0].rating === 4, 'one job, stars kept')
  check((await badge.locator('.notice-count').innerText()) === '2', 'a success does not clear earlier entries')

  // ---- a rule mismatch is a warning with the mismatch and a way to open the job ----
  await addThroughDialog('https://jobs.demo.example/mismatch')
  await importDone()
  await badge.click()
  check((await notices.count()) === 3, 'mismatch added as the newest entry')
  const newest = notices.nth(2)
  check(await newest.locator('li', { hasText: 'Breaks a hard rule' }).isVisible(), 'mismatch reported')
  await shot('06-mismatch')
  await newest.locator('button', { hasText: 'Open the job' }).click()
  await settle()
  check((await center.count()) === 0, '"Open the job" folds the center')
  check(await panel.locator('tr.details-row').first().isVisible(), 'the job opens with its details')
  check(await panel.locator('.job-origin').isVisible(), 'details show where it came from')

  // ---- Stop from the center: nothing saved, no notification ----
  await addThroughDialog('https://jobs.demo.example/role-stop')
  await badge.click()
  await center.locator('button', { hasText: 'Stop' }).click()
  await importDone()
  check((await api<unknown[]>('jobs.list')).length === 2, 'stopped: nothing saved')
  check((await notices.count()) === 3, 'a Stop is not listed as an error')
  await center.locator('button', { hasText: 'Close' }).click()

  // ---- status dropdown with counts ----
  const options = await filter.locator('option').allInnerTexts()
  check(
    JSON.stringify(options) === JSON.stringify(['All (2)', 'New (2)', 'Applied (0)', 'Interview (0)', 'Rejected (0)']),
    `dropdown entries with counts, zeros shown (${options.join(', ')})`
  )
  check((await panel.locator('.status-filter span').innerText()) === 'Application status', 'labelled')
  // A status changed in a row (as the user does it) updates the counts; the chosen filter stays.
  await filter.selectOption('interview')
  await settle()
  check(await panel.locator('text=No jobs with this status here.').isVisible(), 'filtered-out differs from empty DB')
  await filter.selectOption('all')
  await settle()
  await panel.locator('tr.row select.status-select').first().selectOption('applied')
  await until(async () => (await filter.locator('option[value=applied]').innerText()) === 'Applied (1)')
  check(
    (await filter.locator('option[value=applied]').innerText()) === 'Applied (1)',
    'count updates without a restart'
  )
  check((await filter.inputValue()) === 'all', 'the chosen filter is not reset')
  await filter.selectOption('applied')
  await settle()
  check((await panel.locator('tr.row').count()) === 1, 'Applied shows the one applied job')
  // Keyboard: the filter is reached with Tab from the URL form.
  await input.focus()
  let reached = false
  for (let i = 0; i < 4 && !reached; i++) {
    await page.keyboard.press('Tab')
    reached = await filter.evaluate((el) => el === document.activeElement)
  }
  check(reached, 'keyboard: Tab reaches the status filter after the URL form')
  await shot('07-filter')

  // ---- Ashby: the page cannot be read, the app reads the official API (demo stand-in) ----
  await filter.selectOption('all')
  const ashby = 'https://jobs.ashbyhq.com/demo/0f1e2d3c-4b5a-4968-8776-655443322110'
  await submit(ashby)
  await dialog.waitFor()
  check(await dialog.locator('text=official public job API').isVisible(), 'dialog names the official API route')
  await dialog.locator('button.primary').click()
  await until(async () => (await dialog.count()) === 0, 3000)
  await importDone()
  const viaApi = (await api<{ importOrigin: { appSource: { kind: string } | null } | null }[]>('jobs.list')).find(
    (j) => j.importOrigin?.appSource?.kind === 'ashby_api'
  )
  check(Boolean(viaApi), 'Ashby posting added from the API text, origin recorded')
  const unlisted = 'https://jobs.ashbyhq.com/missing/0f1e2d3c-4b5a-4968-8776-655443322110'
  await addThroughDialog(unlisted)
  await importDone()
  await badge.click()
  const last = notices.last()
  check(
    await last.locator('text=not on the company’s public Ashby board').isVisible(),
    'Ashby: why the API did not help'
  )
  check(await last.locator('text=does not mean the job is closed').isVisible(), 'Ashby: not called closed')
  // Long link: the panel stays inside the window.
  const box = await center.boundingBox()
  const width = await page.evaluate(() => window.innerWidth)
  check(Boolean(box && box.x >= 0 && box.x + box.width <= width), 'center fits the window with long links')
  await shot('08-ashby')
  await center.locator('button', { hasText: 'Close' }).click()

  // ---- compact window: no horizontal scroll of the page ----
  const overflow = await page.evaluate(() => {
    const el = document.querySelector('main.content') as HTMLElement
    return el.scrollWidth - el.clientWidth
  })
  check(overflow <= 1, `900×640: no horizontal page scroll (${overflow}px)`)

  // ---- Russian ----
  await api('settings.setLanguage', 'ru')
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Вакансии')
  await settle()
  await badge.click()
  check((await center.locator('h3').innerText()) === 'Уведомления', 'RU: «Уведомления», history kept after reload')
  check((await notices.count()) === 4, 'RU: the same 4 entries')
  check(await center.locator('button', { hasText: 'Закрыть' }).isVisible(), 'RU: «Закрыть»')
  await center.locator('button', { hasText: 'Закрыть' }).click()
  check((await form.locator('label span').innerText()) === 'URL вакансии', 'RU: «URL вакансии»')
  check((await addButton.innerText()) === 'Добавить с AI', 'RU: «Добавить с AI»')
  check((await panel.locator('.status-filter span').innerText()) === 'Статус отклика', 'RU: «Статус отклика»')
  check((await filter.locator('option').first().innerText()).startsWith('Все ('), 'RU: «Все (N)»')
  await shot('09-ru')

  // ---- dismissing one notification (×), in Russian after the reload ----
  await badge.click()
  await center.waitFor()
  const before = await notices.allInnerTexts()
  const firstX = notices.nth(0).locator('button.notice-dismiss')
  check((await firstX.getAttribute('aria-label')) === 'Закрыть уведомление', 'RU: × named «Закрыть уведомление»')
  const xBox = await firstX.boundingBox()
  const itemBox = await notices.nth(0).boundingBox()
  check(
    Boolean(xBox && itemBox && xBox.x + xBox.width <= itemBox.x + itemBox.width && xBox.y - itemBox.y < 12),
    '× sits at the top right of its entry'
  )
  // Keyboard: focus the × and press Enter.
  await firstX.focus()
  await page.keyboard.press('Enter')
  await settle()
  check((await center.count()) === 1, 'the center stays open')
  check((await notices.count()) === before.length - 1, 'only that entry is gone')
  check(
    JSON.stringify(await notices.allInnerTexts()) === JSON.stringify(before.slice(1)),
    'the others keep their order'
  )
  check((await badge.locator('.notice-count').innerText()) === String(before.length - 1), 'counter updated')
  check(
    await notices
      .nth(0)
      .locator('button.notice-dismiss')
      .evaluate((el) => el === document.activeElement),
    'focus moves to the next entry’s ×'
  )
  // Folded, another section, back, reopened: it does not come back.
  await center.locator('button', { hasText: 'Закрыть' }).first().click()
  await ui.open('Компании')
  await settle()
  await ui.open('Вакансии')
  await badge.click()
  check((await notices.count()) === before.length - 1, 'a dismissed entry does not return')

  // A running task is untouched by dismissing.
  await center.locator('button', { hasText: 'Закрыть' }).first().click()
  await submit('https://jobs.demo.example/role-while-dismissing')
  await dialog.waitFor()
  await dialog.locator('button.primary').click()
  await until(async () => (await dialog.count()) === 0, 3000)
  await badge.click()
  await center.waitFor()
  while ((await notices.count()) > 0) {
    await notices.nth(0).locator('button.notice-dismiss').click()
    await settle()
  }
  check(await center.locator('.notice-empty').isVisible(), 'last one dismissed: empty state')
  check(await center.locator('.notice-running').isVisible(), 'the running task is still shown')
  check(
    await center
      .locator('button', { hasText: 'Закрыть' })
      .first()
      .evaluate((el) => el === document.activeElement),
    'focus goes to Close when nothing is left'
  )
  await shot('10-dismissed')
  await importDone()
  check(
    (await api<{ url: string }[]>('jobs.list')).some((j) => j.url.includes('role-while-dismissing')),
    'the task finished and saved its job'
  )
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
