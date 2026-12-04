/**
 * End-to-end check of Stage 8 in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * A demo search finds two jobs (interest high and medium) and keeps one company for watching. Checks the run
 * summary (fewer than the limit, ranking note), the three assessment chips, "Why this job", companies to watch
 * with stars, the feedback block, the "Best match" order in Found jobs and the "Watching" filter in Companies,
 * then Russian in a compact window. Screenshots go to out/ui-check-ranking/ (ignored by git).
 *
 * Usage: npm run ui:check-ranking
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-ranking')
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

  await ui.open('Search')
  const launch = page.locator('dialog.launch-dialog[open]')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  await launch.waitFor()
  await launch.locator('button', { hasText: 'Check parameters' }).click()
  await launch.locator('.launch-brief').waitFor()
  await launch.locator('button', { hasText: 'Start search' }).click()
  const summary = page.locator('.search-status[data-state="finished"]')
  await summary.waitFor({ timeout: 20_000 })

  const search = page.locator('main > div:not([hidden])').first()
  const summaryText = await summary.innerText()
  check(summaryText.includes('New jobs: 2 of the limit 5'), 'fewer than the limit is explained')
  check(
    ((await search.locator('.results-head [role=tooltip]').textContent()) ?? '').includes(
      'Ordered from the best match'
    ),
    'ranking note in the results heading tooltip'
  )
  const rows = search.locator('table.jobs-table tbody tr.row')
  check((await rows.count()) === 2, 'two jobs')
  const firstRow = await rows.first().innerText()
  check(firstRow.includes('Senior Frontend Engineer'), 'the high-interest job is first')
  check(
    firstRow.includes('Rules: met') &&
      firstRow.includes("Model's interest estimate: high") &&
      firstRow.includes('Vacancy is open: not confirmed'),
    'three separate chips'
  )
  await rows.first().locator('button.details-toggle').click()
  const details = await search.locator('tr.details-row').first().innerText()
  check(/why this job/i.test(details) && details.includes('Direction of the search: matches'), 'why this job')
  check(details.includes('Not your stars and not a chance of being hired'), 'interest is not stars or hiring chance')
  await shot(page, '01-results')

  const watch = search.locator('.run-watch')
  check((await watch.innerText()).includes('Spanlytics (DEMO)'), 'company to watch listed apart from the jobs')
  check((await watch.locator('.stars-wrap').count()) === 1, 'the watched company can be rated')
  const feedback = await search.locator('.run-feedback').innerText()
  check(feedback.includes('Company preferences') && feedback.includes('not built yet'), 'profiles to rebuild shown')
  await watch.scrollIntoViewIfNeeded()
  await shot(page, '02-watch-feedback')

  // ---- Found jobs: best match order ----
  await ui.open('Jobs')
  const panel = page.locator('#jobs-panel-found')
  await panel.locator('select[aria-label="Order"]').selectOption('best')
  check(
    (await panel.locator('tbody tr.row').first().innerText()).includes('Senior Frontend Engineer'),
    'Found jobs: best match first'
  )

  // ---- Companies: watching filter ----
  await ui.open('Companies')
  const list = page.locator('#companies-panel-list')
  await list.locator('button', { hasText: 'Watching (1)' }).click()
  const companyRows = list.locator('tbody tr.row')
  check(
    (await companyRows.count()) === 1 && (await companyRows.first().innerText()).includes('Spanlytics'),
    'Companies: Watching filter'
  )
  await companyRows.first().locator('button.company-name').click()
  check((await list.locator('.watch-box').innerText()).includes('no open frontend role'), 'card shows the reason')
  await shot(page, '03-companies')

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
  await page.locator('.run-watch').waitFor()
  check((await page.locator('.job-indicators').first().innerText()).includes('Оценка интереса моделью'), 'RU: chips')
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
