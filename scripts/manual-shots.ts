/** Documentation screenshots: isolated demo data, fake research, no inference or subscription usage. Build first. */
import { mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { openApp } from './ui/app'

const out = resolve('Manuals/images')
mkdirSync(out, { recursive: true })
// Some coding environments set this for CLI helpers; screenshots need Electron's GUI process.
delete process.env.ELECTRON_RUN_AS_NODE
const ui = await openApp({ width: 1440, height: 1000 })
const { page } = ui
page.setDefaultTimeout(15000)
const shot = async (name: string) => {
  await page.mouse.move(1400, 980)
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(out, `${name}.png`) })
  console.log(`Saved ${name}.png`)
}
try {
  await page.evaluate(async () => {
    const api = window.api
    await api.profile.saveResumeText(
      'DEMO CANDIDATE\nFrontend engineer building data-heavy interfaces with React and TypeScript.\n' +
        'Built analytics dashboards, interactive SVG charts and accessible forms.\n' +
        'Set up Nx monorepos, Playwright tests and CI checks. Worked with product and design teams.'
    )
    await api.profile.savePreferences({
      countries: ['DE', 'NL'],
      minSalary: 90000,
      currency: 'EUR',
      wishes: 'Product teams, complex interfaces and developer tools. Prefer remote-friendly work.'
    })
    await api.profile.saveCriteria({
      hard: {
        targetRoles: ['Frontend Engineer'],
        requiredFrameworksAnyOf: ['React', 'Angular'],
        excludedSeniority: ['Principal'],
        excludedRoleTypes: ['Engineering Manager'],
        excludedDomains: ['Gambling'],
        mustNotClaim: ['Production Rust experience'],
        excludedCompanyCountries: []
      }
    })
    await api.interestAreas.add({
      name: 'Developer tools',
      description: 'Interfaces for engineers',
      examples: ['Telemetry dashboards', 'Visual workflow editors']
    })
  })
  await page.reload()
  await page.locator('nav.sidebar').waitFor()
  if (!(await page.locator('.sidebar-account').getAttribute('class'))?.includes('collapsed'))
    await page.locator('.account-toggle').click()
  await ui.open('About me')
  await page.locator('#profile-block-resume .collapsible-toggle').click()
  await shot('profile-resume')
  await page.locator('#profile-block-resume .collapsible-toggle').click()
  await page.locator('#profile-block-wishes .collapsible-toggle').click()
  await shot('profile-preferences')
  await page.locator('#profile-block-wishes .collapsible-toggle').click()
  await page.locator('#profile-block-roleRules .collapsible-toggle').click()
  await shot('profile-rules')
  await ui.open('Search')
  await page.locator('main button.primary.big', { hasText: 'Start search' }).click()
  const dialog = page.locator('dialog.launch-dialog[open]')
  await dialog.waitFor()
  await shot('search-parameters')
  await dialog.locator('button', { hasText: 'Check parameters' }).click()
  await dialog.locator('.launch-brief').waitFor()
  await shot('search-confirmation')
  await dialog.locator('button', { hasText: 'Start search' }).click()
  await page.locator('.search-status[data-state="finished"]').waitFor({ timeout: 40000 })
  await shot('search-results')
  await page.evaluate(async () => {
    const api = window.api
    const jobs = await api.jobs.list()
    for (const [i, job] of jobs.entries()) {
      await api.jobs.setRating(job.id, i === 0 ? 5 : 3)
      await api.jobs.setNote(
        job.id,
        i === 0
          ? 'I like the data visualization work and product ownership.'
          : 'Interesting product; I would prefer more frontend work.'
      )
    }
    const companies = await api.companies.list()
    for (const c of companies) {
      await api.companies.setRating(c.id, 4)
    }
    await api.companyInfo.fill(
      companies.map((c) => c.id),
      null,
      null,
      false,
      'openai'
    )
    await api.preferences.build('company')
    await api.preferences.build('job')
  })
  await ui.open('Jobs')
  await shot('jobs')
  await page.locator('#jobs-panel-found .details-toggle').first().click()
  await shot('job-details')
  await page.locator('#jobs-tab-preferences').click()
  await shot('job-preferences')
  await ui.open('Companies')
  await shot('companies')
  await page.locator('button.company-name').first().click()
  await page.locator('.company-card').waitFor()
  await shot('company-details')
  await page.locator('#companies-tab-preferences').click()
  await shot('company-preferences')
} finally {
  await ui.close()
}
