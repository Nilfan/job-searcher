/**
 * Plan 4.7, "additional readiness checks", in the real app (demo mode: fake Codex, no plan usage, throwaway data).
 *
 * Jobs menu item: no jobs at all; only found; only dropped; a filter that hides every row; deleting the last job
 * and the first one appearing; Jobs → Preferences reachable by a direct link without jobs.
 * Search: no resume, a resume of only spaces, wishes only, a typed resume without a file, the link to the resume,
 * saving and clearing the resume, and the service refusing a direct call.
 *
 * Usage: npm run ui:check-readiness
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openApp } from './ui/app'

const out = resolve('out/ui-check-readiness')
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

const ui = await openApp({ width: 1280, height: 820 })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && !m.text().includes('E:') && errors.push(m.text()))
const jobsItem = page.locator('nav.sidebar ul button', { hasText: 'Jobs' })
const start = page.locator('main button.primary.big')
const settle = () => page.waitForTimeout(400)
/** Waits up to 5 s for a condition that follows an app event (search finished, data cleared). */
const until = async (cond: () => Promise<boolean>, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) if (await cond()) return true
  return cond()
}
/** Calls the app's own IPC API from the page, like its screens do. */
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

try {
  // ---- Search readiness ----
  await ui.open('Search')
  check(await start.isDisabled(), 'no resume: Start search disabled (the seeded wishes alone are not enough)')
  check(await page.locator('main button.need-resume').isVisible(), 'no resume: the link to the resume is shown')

  // The service refuses too, whatever the window shows.
  const state = await api<{ initial: unknown; fingerprint: string }>('search.launchState')
  const refused = await api('search.preview', state.initial, state.fingerprint).then(
    () => 'accepted',
    (e: Error) => e.message
  )
  check(refused.includes('E:needResume'), 'no resume: a direct preview call is refused with E:needResume')

  // A resume of only spaces cannot be saved; the button stays disabled.
  await page.locator('main button.need-resume').click()
  await page.locator('#profile-resume-card button', { hasText: 'Write the text instead' }).click()
  await page.locator('#profile-resume').fill('    ')
  await page
    .locator('main button', { hasText: /^Save$/ })
    .first()
    .click()
  await settle()
  await ui.open('Search')
  if (await page.locator('dialog[open]').count())
    await page.locator('dialog[open] button', { hasText: /Leave/ }).click()
  await settle()
  check(await start.isDisabled(), 'spaces only: still disabled')

  // A typed resume without a file enables it; clearing it disables it again.
  await api('profile.saveResumeText', 'Senior Frontend Engineer, React')
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Search')
  check(!(await start.isDisabled()), 'typed resume without a file: Start search enabled')
  check((await page.locator('main button.need-resume').count()) === 0, 'typed resume: the link is gone')
  await api('profile.removeResume')
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  await ui.open('Search')
  check(await start.isDisabled(), 'resume cleared: disabled again')
  await api('profile.saveResumeText', 'Senior Frontend Engineer, React')
  await page.reload()
  await page.locator('nav.sidebar').waitFor()

  // ---- Jobs menu item ----
  check(await until(async () => !(await jobsItem.isDisabled())), 'no jobs at all: Jobs available (plan 4.8)')

  // Jobs → Preferences by a direct link, without any job: from the search dialog.
  await ui.open('Search')
  await start.click()
  const dialog = page.locator('dialog.launch-dialog[open]')
  await dialog.waitFor()
  const jobPrefs = dialog
    .locator('details.launch-block')
    .filter({ has: page.locator('summary', { hasText: 'Job preferences' }) })
  await jobPrefs.locator('summary').click()
  await jobPrefs.locator('button', { hasText: 'Open preferences' }).click()
  await settle()
  check(
    await page.locator('[role=tabpanel][id*=preferences]:not([hidden])').first().isVisible(),
    'direct link opens Jobs → Preferences without any job'
  )
  await page.screenshot({ path: join(out, '01-preferences-without-jobs.png') })

  // A demo search makes found and dropped jobs; the item stays available.
  await ui.open('Search')
  await start.click()
  await dialog.waitFor()
  const direction = dialog
    .locator('details.launch-block')
    .filter({ has: page.locator('summary', { hasText: 'Direction' }) })
  await direction.locator('label', { hasText: 'My own direction' }).click()
  await direction.locator('textarea').fill('Product frontend')
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  await dialog.locator('button', { hasText: 'Start search' }).click()
  await page.locator('.search-status[data-state="finished"]').waitFor({ timeout: 20_000 })
  await settle()
  check(await until(async () => !(await jobsItem.isDisabled())), 'found and dropped jobs: Jobs enabled')

  // A filter that hides every row does not count.
  await ui.open('Jobs')
  await page.locator('[role=tab]', { hasText: 'Found jobs' }).click()
  await page.locator('[role=tabpanel][id*=found] .status-filter select').selectOption('interview')
  await settle()
  check(await until(async () => !(await jobsItem.isDisabled())), 'a filter hiding every row: Jobs stays enabled')

  // Only dropped jobs.
  const found = await api<{ id: number }[]>('jobs.list')
  for (const j of found) await api('jobs.delete', j.id)
  await settle()
  check((await api<unknown[]>('dropped.list')).length > 0, 'setup: dropped jobs remain')
  check(await until(async () => !(await jobsItem.isDisabled())), 'only dropped jobs: Jobs enabled')

  // Deleting the last records: still available, and the open page is not closed.
  await api('data.clear', 'dropped')
  await settle()
  check(await until(async () => !(await jobsItem.isDisabled())), 'last job gone: Jobs stays available (plan 4.8)')
  check((await page.locator('[role=tabpanel][id*=found]').count()) > 0, 'the open Jobs page stays open')
  await page.screenshot({ path: join(out, '02-jobs-emptied-while-open.png') })

  // Only found jobs: the first job appears (a search again), then dropped ones are cleared.
  await ui.open('Search')
  await start.click()
  await dialog.waitFor()
  await direction.locator('label', { hasText: 'My own direction' }).click()
  await direction.locator('textarea').fill('Product frontend')
  // The companies of the first search are now known, so the new draft leaves them out (plan 4.7): allow them.
  const companies = dialog
    .locator('details.launch-block')
    .filter({ has: page.locator('summary', { hasText: 'Company blacklist' }) })
  await companies.locator('summary').click()
  await companies.locator('button', { hasText: /^Untick all$/ }).click()
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  await dialog.locator('button', { hasText: 'Start search' }).click()
  await until(async () => (await api<unknown[]>('jobs.list')).length > 0, 20_000)
  // Stage 6: jobs are saved after each batch, so wait for the whole run before clearing (no clearing while it runs).
  await until(async () => !(await api<boolean>('search.isRunning')), 20_000)
  await api('data.clear', 'dropped')
  await settle()
  check((await api<unknown[]>('jobs.list')).length > 0, 'setup: found jobs only')
  check(await until(async () => !(await jobsItem.isDisabled())), 'only found jobs: Jobs enabled')
  check((await jobsItem.getAttribute('title')) === null, 'enabled: no "No jobs yet" hint')
} finally {
  await ui.close()
}

if (errors.length) failures.push(`console errors:\n${errors.join('\n')}`)
console.log(`\nScreenshots: ${out}`)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
}
