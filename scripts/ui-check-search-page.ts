/**
 * Check of plan 8.1 (search page) in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * While a search runs:
 * - the status sticks to the top and names what the batch checks;
 * - "Search logs" is closed by default and keeps the user's choice;
 * - the message box follows new messages only while scrolled to the bottom, and never scrolls the page.
 * After the run:
 * - the logs' header line;
 * - the "Found jobs" heading with its tooltip (mouse and keyboard);
 * - the one-line indicators;
 * - the framed, collapsible "Dropped";
 * - companies to watch: the order of a row, and the link that opens the company's card.
 * Then Russian in a compact window. Screenshots go to out/ui-check-search-page/ (ignored by git).
 *
 * Usage: npm run ui:check-search-page
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-search-page')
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

const logs = page.locator('details.search-logs')
const box = logs.locator('.progress')
const lines = () => box.locator('> div').count()
const boxState = () =>
  box.evaluate((el) => ({ top: el.scrollTop, bottom: el.scrollHeight - el.clientHeight - el.scrollTop }))
const pageScroll = () => page.evaluate(() => document.querySelector('main.content')?.scrollTop ?? 0)
async function nextLine(after: number) {
  for (let i = 0; i < 100 && (await lines()) <= after; i++) await page.waitForTimeout(50)
  return (await lines()) > after
}

try {
  await page.evaluate(async () => {
    const api = (
      window as unknown as {
        api: {
          profile: { saveResumeText(t: string): Promise<void> }
          interestAreas: { add(a: { name: string; description: string; examples: string[] }): Promise<unknown> }
        }
      }
    ).api
    await api.profile.saveResumeText('Senior Frontend Engineer. React, TypeScript, data visualization.')
    await api.interestAreas.add({ name: 'Observability', description: '', examples: [] })
  })
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  // A small message box, so a few demo messages already overflow it.
  await page.addStyleTag({
    content: '.search-logs .progress { height: 48px !important; min-height: 48px !important; }'
  })

  await ui.open('Search')
  const launch = page.locator('dialog.launch-dialog[open]')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  await launch.waitFor()
  await launch.locator('button', { hasText: 'Check parameters' }).click()
  await launch.locator('.launch-brief').waitFor()
  await launch.locator('button', { hasText: 'Start search' }).click()

  // ---- while running ----
  const status = page.locator('.search-status[data-state="running"]')
  await status.waitFor({ timeout: 10_000 })
  check((await status.evaluate((el) => getComputedStyle(el).position)) === 'sticky', 'status is sticky while running')
  await page.locator('.search-focus', { hasText: 'The model is choosing what to check' }).waitFor({ timeout: 10_000 })
  check(true, 'automatic direction: no invented focus')
  check(!(await logs.evaluate((el) => (el as HTMLDetailsElement).open)), 'logs are closed by default')
  check((await logs.locator('> summary').innerText()).includes('running'), 'logs header: running state')

  await logs.locator('> summary').click()
  await box.waitFor()
  const page0 = await pageScroll()
  let n = await lines()
  check(await nextLine(n), 'new message arrives')
  check((await boxState()).bottom < 8, 'at the bottom: follows new messages')
  await box.evaluate((el) => (el.scrollTop = 0))
  await page.waitForTimeout(100)
  n = await lines()
  check(await nextLine(n), 'another message arrives')
  check((await boxState()).top === 0, 'scrolled up: the position is kept')
  check((await pageScroll()) === page0, 'the page itself does not scroll')
  await box.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await page.waitForTimeout(100)
  n = await lines()
  if (await nextLine(n)) check((await boxState()).bottom < 8, 'back at the bottom: follows again')
  await shot(page, '01-running')

  // ---- after the run ----
  const finished = page.locator('.search-status[data-state="finished"]')
  await finished.waitFor({ timeout: 20_000 })
  check(await logs.evaluate((el) => (el as HTMLDetailsElement).open), 'logs stay open after the run (user choice)')
  check(
    (await box.innerText()).includes(
      'Checking now (suggested by the last batch): Demo: companies building feature-flag products'
    ),
    'batch 2 checked the step the last batch suggested'
  )
  const header = await logs.locator('> summary').innerText()
  check(/found 2/.test(header) && /dropped 3/.test(header) && !header.includes('running'), 'logs header: counts')
  await logs.locator('> summary').click()
  check(!(await logs.evaluate((el) => (el as HTMLDetailsElement).open)), 'logs close on click')
  check((await finished.innerText()).includes('Stopped:'), 'outcome visible with the logs closed')

  const head = page.locator('.results-head')
  check((await head.locator('h3').innerText()) === 'Found jobs (2)', 'results heading')
  const tip = head.locator('[role=tooltip]')
  await head.locator('button').hover()
  await tip.waitFor({ state: 'visible' })
  check((await tip.innerText()).includes('Ordered from the best match'), 'heading tooltip on hover')
  await page.mouse.move(5, 700)
  await tip.waitFor({ state: 'hidden' })
  await head.locator('button').focus()
  await tip.waitFor({ state: 'visible' })
  check(true, 'heading tooltip on keyboard focus')
  await page.keyboard.press('Escape')

  const indicators = page.locator('.search-status ~ * .job-indicators, .table-x .job-indicators').first()
  const ind = await indicators.evaluate((el) => ({
    display: getComputedStyle(el).display,
    wrap: getComputedStyle(el).flexWrap,
    items: [...el.children].map((c) => (c as HTMLElement).innerText)
  }))
  check(
    ind.display === 'flex' &&
      ind.wrap === 'wrap' &&
      ind.items[0].startsWith('Germany') &&
      ind.items.some((x) => x.startsWith('Rules')) &&
      ind.items.at(-1)!.startsWith('Vacancy is open'),
    'country fits and chips in one wrapping line, in order'
  )

  const dropped = page.locator('details.run-dropped')
  check(!(await dropped.evaluate((el) => (el as HTMLDetailsElement).open)), 'Dropped is collapsed')
  await dropped.locator('summary').focus()
  await page.keyboard.press('Enter')
  check(await dropped.evaluate((el) => (el as HTMLDetailsElement).open), 'Dropped opens with the keyboard')
  check((await dropped.innerText()).includes('Tracewise (DEMO)'), 'Dropped lists the candidates')
  const frame = await dropped.evaluate((el) => getComputedStyle(el).borderTopStyle)
  const watchFrame = await page.locator('.run-watch').evaluate((el) => getComputedStyle(el).borderTopStyle)
  check(frame === watchFrame && frame === 'solid', 'Dropped is framed like Companies to watch')

  const watchRow = page.locator('.run-watch li').first()
  const order = await watchRow.evaluate((li) =>
    [...li.childNodes]
      .map((n) =>
        n instanceof HTMLElement
          ? n.classList.contains('stars-wrap')
            ? 'stars'
            : n.matches('button')
              ? 'link'
              : n.innerText.trim().startsWith('—')
                ? 'reason'
                : 'other'
          : 'text'
      )
      .filter((x) => x !== 'text')
  )
  check(order.join(',') === 'link,stars,reason', `watch row order: ${order.join(',')}`)
  await shot(page, '02-finished')

  await watchRow.locator('button.company-link').focus()
  await page.keyboard.press('Enter')
  const card = page.locator('#companies-panel-list .company-card > h3')
  await card.waitFor()
  check((await card.innerText()).includes('Spanlytics (DEMO)'), 'the link opens the company card')
  check(
    (await page.locator('#companies-panel-list tr.row.selected').innerText()).includes('Spanlytics'),
    'the company is selected in the list'
  )
  await shot(page, '03-company')

  // ---- the message box: 4x the old height by default, resizable taller but not shorter ----
  await page.evaluate(() =>
    document.querySelectorAll('style').forEach((s) => s.textContent?.includes('48px') && s.remove())
  )
  await ui.open('Search')
  await logs.locator('> summary').click()
  const size = await box.evaluate((el) => {
    const cs = getComputedStyle(el)
    const before = el.getBoundingClientRect().height
    el.style.height = '100px' // what dragging it shorter would ask for
    const shorter = el.getBoundingClientRect().height
    el.style.height = '1000px'
    const taller = el.getBoundingClientRect().height
    el.style.height = ''
    return { resize: cs.resize, before, shorter, taller, expected: 800 }
  })
  check(Math.abs(size.before - size.expected) < 2, `default height ${size.before}px (4x the old 200px)`)
  check(size.resize === 'vertical', 'resizable vertically')
  check(size.shorter >= size.before - 1, 'cannot be made shorter than the default')
  check(size.taller > size.before, 'can be made taller')
  await logs.locator('> summary').click()

  // ---- plan 8.1: a dimmed row says why; an open one is not dimmed ----
  await ui.open('Search')
  const rows = page.locator('.table-x table.jobs-table tbody tr.row')
  check((await page.locator('.table-x tr.row.unsuitable').count()) === 0, 'open jobs are not dimmed')
  await page.evaluate(async () => {
    const api = (
      window as unknown as {
        api: {
          jobs: {
            list(): Promise<{ id: number; title: string }[]>
            setValidity(id: number, v: string, r: string | null): Promise<unknown>
          }
        }
      }
    ).api
    const job = (await api.jobs.list()).find((j) => j.title === 'Product Engineer (Frontend)')!
    await api.jobs.setValidity(job.id, 'closed', null)
  })
  const closedRow = rows.filter({ hasText: 'Product Engineer (Frontend)' })
  await closedRow.locator('.dim-reason').waitFor()
  const closedText = await closedRow.locator('.job-indicators').innerText()
  check(
    (await closedRow.getAttribute('class'))!.includes('unsuitable') && closedText.includes('Closed (marked by you)'),
    'a dimmed row names the reason in text'
  )
  check(!closedText.includes('Vacancy is open'), 'no contradicting "Vacancy is open" next to "Closed"')
  await shot(page, '04-closed')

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
  const ruHeader = await page.locator('details.search-logs > summary').innerText()
  check(ruHeader.includes('Логи поиска') && ruHeader.includes('найдено 2'), 'RU: logs header')
  check((await page.locator('.results-head h3').innerText()) === 'Найденные вакансии (2)', 'RU: results heading')
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'compact window: no sideways page scroll'
  )
  await shot(page, '05-ru-compact')
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
