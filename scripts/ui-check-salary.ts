/**
 * End-to-end check of Stage 7 in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 * A demo search stores two jobs without salary. Then on Jobs → Found jobs: ticking rows shows the counter and
 * Fill Expected Salary; the dialog lists what will be researched; the run fills a similar-role reference; a second
 * run with the same job skips it as known. Then the details in Russian, in a compact window.
 * Screenshots go to out/ui-check-salary/ (ignored by git).
 *
 * Usage: npm run ui:check-salary
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-salary')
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

  // ---- a demo search stores two jobs without salary ----
  await ui.open('Search')
  const launch = page.locator('dialog.launch-dialog[open]')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  await launch.waitFor()
  await launch.locator('button', { hasText: 'Check parameters' }).click()
  await launch.locator('.launch-brief').waitFor()
  await launch.locator('button', { hasText: 'Start search' }).click()
  await page.locator('.search-status[data-state="finished"]').waitFor({ timeout: 20_000 })

  await ui.open('Jobs')
  // Other pages stay mounted (hidden): everything is looked up inside the Found jobs panel.
  const panel = page.locator('#jobs-panel-found')
  const table = panel.locator('table.jobs-table').first()
  await table.waitFor()
  check((await panel.locator('.job-salary', { hasText: 'Salary unknown' }).count()) === 2, 'both jobs: salary unknown')
  check(
    await panel.locator('button', { hasText: 'Fill Expected Salary' }).isDisabled(),
    'button disabled without a selection'
  )

  // ---- tick one job and research it ----
  await table.locator('tbody tr.row').first().locator('td.check-col input').check()
  check(await panel.locator('.selection-actions', { hasText: 'Selected: 1' }).isVisible(), 'counter shows 1 selected')
  await panel.locator('button', { hasText: 'Fill Expected Salary' }).click()
  const dialog = page.locator('dialog.fill-dialog[open]')
  await dialog.waitFor()
  const dialogText = await dialog.innerText()
  check(dialogText.includes('Will be researched (1)'), 'dialog: one job to research')
  await shot(page, '01-dialog')
  await dialog.locator('button.primary', { hasText: 'Look up 1' }).click()
  await panel.locator('.fill-progress', { hasText: 'Expected salary: 1 found' }).waitFor({ timeout: 15_000 })
  check(true, 'progress: one found')
  const first = table.locator('tbody tr.row').first()
  check((await first.locator('.job-salary').innerText()).includes('Similar-role reference'), 'row: basis shown')
  await shot(page, '02-found')

  // ---- both ticked: the researched one is skipped as known ----
  await table.locator('thead th.check-col input').check()
  check(await panel.locator('.selection-actions', { hasText: 'Selected: 2' }).isVisible(), 'select all: 2 selected')
  await panel.locator('button', { hasText: 'Fill Expected Salary' }).click()
  await dialog.waitFor()
  const second = await dialog.innerText()
  check(
    second.includes('Will be researched (1)') && second.includes('Salary already known, skipped (1)'),
    'dialog: one researched, one skipped as known'
  )
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  await panel.locator('button.link', { hasText: 'Clear selection' }).click()
  check(
    (await panel.locator('button', { hasText: 'Fill Expected Salary' }).isDisabled()) &&
      (await panel.locator('button.link', { hasText: 'Clear selection' }).isDisabled()),
    'clear selection disables the controls again'
  )

  // ---- details ----
  await first.locator('button.details-toggle').click()
  const details = panel.locator('tr.details-row').first()
  const detailText = await details.innerText()
  check(detailText.includes('A reference, not a salary offer for this job.'), 'details: reference is not an offer')
  check(detailText.includes('Compared with:'), 'details: what it was compared with')
  check(/^brief$/im.test(detailText) && detailText.includes('Level: Senior (demo)'), 'details: brief shown')
  await shot(page, '03-details')

  // ---- Russian, compact window ----
  await page.evaluate(() =>
    (window as unknown as { api: { settings: { setLanguage(l: string): Promise<void> } } }).api.settings.setLanguage(
      'ru'
    )
  )
  await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 640))
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Вакансии')
  await panel.locator('.job-salary', { hasText: 'Ориентир по похожей роли' }).first().waitFor()
  check(true, 'RU: basis label')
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
