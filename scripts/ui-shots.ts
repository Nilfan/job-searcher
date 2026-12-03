/**
 * Screenshots of every section and of the "Search parameters" dialog, in demo mode (no ChatGPT usage).
 *
 * Usage: npm run ui:shots -- [--out <dir>] [--size 1280x800]
 * Default folder: out/ui-shots (ignored by git).
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openApp } from './ui/app'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const out = resolve(flag('--out') ?? 'out/ui-shots')
const [width, height] = (flag('--size') ?? '1280x800').split('x').map(Number)
mkdirSync(out, { recursive: true })

const ui = await openApp({ width, height })
const { page } = ui
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

try {
  const sections = await page.locator('nav.sidebar ul button').allInnerTexts()
  for (const [i, label] of sections.entries()) {
    await ui.open(label)
    await page.waitForTimeout(300)
    const file = join(
      out,
      `${String(i + 1).padStart(2, '0')}-${label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.png`
    )
    await page.screenshot({ path: file })
    console.log('saved', file)
  }

  // The Search parameters dialog (Stage 5), with every block open.
  await ui.open(sections[0])
  await page.locator('main button.primary.big').click()
  const dialog = page.locator('dialog.launch-dialog[open]')
  await dialog.waitFor()
  await dialog.screenshot({ path: join(out, 'launch-dialog.png') })
  await dialog
    .locator('details.launch-block')
    .evaluateAll((els) => els.forEach((d) => ((d as HTMLDetailsElement).open = true)))
  await page.waitForTimeout(200)
  await dialog.screenshot({ path: join(out, 'launch-dialog-open.png') })
  console.log('saved', join(out, 'launch-dialog.png'), join(out, 'launch-dialog-open.png'))
} finally {
  await ui.close()
}

if (errors.length) {
  console.error(`Console errors (${errors.length}):\n${errors.join('\n')}`)
  process.exitCode = 1
}
