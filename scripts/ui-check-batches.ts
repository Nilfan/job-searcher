/**
 * End-to-end check of Stage 6 in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * The demo adapter answers in two batches: batch 1 finds one job and has more to search, batch 2 finds the second
 * and reports the direction exhausted. Checks the live progress, the stop reason, the plan and the batches of the
 * last run, then a second run (both jobs found again), in English and in Russian in a compact window.
 * Screenshots go to out/ui-check-batches/ (ignored by git).
 *
 * Usage: npm run ui:check-batches
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-batches')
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
const dialog = page.locator('dialog.launch-dialog[open]')

async function search(start: string, check: string, confirm: string, allowKnown = false) {
  await page.locator('main button.primary.big', { hasText: start }).click()
  await dialog.waitFor()
  if (allowKnown) {
    // Plan 4.7: the dialog starts with every known company left out; allow them for this run.
    const companies = dialog
      .locator('details.launch-block')
      .filter({ has: page.locator('summary', { hasText: 'Company blacklist' }) })
    await companies.locator('summary').click()
    await companies.locator('button', { hasText: /^Untick all$/ }).click()
  }
  await dialog.locator('button', { hasText: check }).click()
  await dialog.locator('.launch-brief').waitFor()
  await dialog.locator('button', { hasText: confirm }).click()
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
    // An interest area gives the automatic direction something to go on (plan 4.6).
    await api.interestAreas.add({ name: 'Observability', description: '', examples: [] })
  })
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Search')

  // ---- first run ----
  await search('Start search', 'Check parameters', 'Start search')
  const tally = page.locator('.live-tally')
  await tally.waitFor({ timeout: 10_000 })
  check((await tally.innerText()).startsWith('Batch 1/4'), 'live line shows the batch while running')
  await page.locator('.live-tally', { hasText: 'new jobs 1/5' }).waitFor({ timeout: 10_000 })
  check(true, 'progress shows the accepted jobs against the limit after batch 1')
  await shot(page, '01-running')

  // Plan 8.1: the outcome stays in the status; the run's details are in "Search logs", closed by default.
  const status = page.locator('.search-status[data-state="finished"]')
  await status.waitFor({ timeout: 15_000 })
  const statusText = await status.innerText()
  check(statusText.includes('Stopped: nothing more was found within your wishes and rules.'), 'stop reason: exhausted')
  check(!statusText.includes('Partial result'), 'a completed run is not partial')
  await page.locator('details.search-logs > summary').click()
  const summary = page.locator('.run-summary')
  const text = await summary.innerText()
  check(text.includes('Found: 2 (new 2)'), 'both batches stored their job')
  await summary.locator('summary', { hasText: 'Batches (2)' }).click()
  await summary.locator('summary', { hasText: 'Plan of this run' }).click()
  const open = await summary.innerText()
  check(open.includes('Batch 1: candidates 4, new 1, stored 1'), 'batch 1 line')
  check(open.includes('companies → roles') && open.includes('exhausted'), 'batch 2 direction with path and outcome')
  check(open.includes('Employers looked at: Observa (DEMO)'), 'employers of a batch')
  check(open.includes('Directions: chosen by the model'), 'plan: automatic directions')
  check(open.includes('Source: only the web search'), 'plan: the real source only')
  check(open.includes('Earlier runs: none with saved batches'), 'plan: first run has no history')
  await shot(page, '02-first-run')

  // ---- second run: both jobs found again; the plan names what the first run did ----
  await search('Start search', 'Check parameters', 'Start search', true)
  // The logs stay open: a new run does not change it.
  await page
    .locator('.run-summary', { hasText: 'Found: 2 (new 0)' })
    .waitFor({ timeout: 15_000 })
    .catch(async (e) => {
      await shot(page, '03-second-run-failed')
      console.log(await page.locator('main').innerText())
      throw e
    })
  await page.locator('.run-summary summary', { hasText: 'Plan of this run' }).click()
  const second = await page.locator('.run-summary').innerText()
  check(
    second.includes('exhausted: Demo: companies building feature-flag products'),
    'plan: earlier exhausted direction'
  )
  check((await page.locator('.badge', { hasText: 'seen before' }).count()) >= 2, 'jobs found again are "seen before"')
  await shot(page, '03-second-run')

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
  await page.locator('details.search-logs > summary', { hasText: 'Логи поиска' }).click()
  const ru = page.locator('.run-summary')
  await ru.waitFor()
  await ru.locator('summary', { hasText: 'Порции (2)' }).click()
  const ruText = (await page.locator('.search-status').innerText()) + '\n' + (await ru.innerText())
  check(ruText.includes('Остановлено: в рамках ваших пожеланий и правил больше ничего не нашлось.'), 'RU: stop reason')
  check(ruText.includes('Порция 1: кандидатов'), 'RU: batch line')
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
