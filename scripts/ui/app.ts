/**
 * Drives the built app with Playwright's Electron API, in demo mode only: the fake Codex adapter (no ChatGPT
 * plan usage) and a throwaway data folder, so the real database and sign-in are never touched.
 * Build first (`npm run build`); the app starts from `out/main/index.js`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'

export interface UiApp {
  app: ElectronApplication
  page: Page
  /** The throwaway data folder of this run (database, settings). */
  dataDir: string
  /** Opens a section from the left menu by its visible label. */
  open(section: string): Promise<void>
  close(): Promise<void>
}

export async function openApp(
  options: { width?: number; height?: number; keepData?: boolean; dataDir?: string } = {}
): Promise<UiApp> {
  const root = resolve(import.meta.dirname, '../..')
  // `dataDir` reopens the folder of an earlier run (pass `keepData` to that run).
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'job-searcher-ui-'))
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: { ...process.env, JOB_SEARCHER_FAKE_CODEX: '1', JOB_SEARCHER_DATA_DIR: dataDir }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.locator('nav.sidebar').waitFor()
  if (options.width && options.height) {
    const { width, height } = options
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.width, size.height),
      {
        width,
        height
      }
    )
  }
  return {
    app,
    page,
    dataDir,
    async open(section) {
      await page.locator('nav.sidebar ul button', { hasText: section }).click()
    },
    async close() {
      // Closing the window only hides it to the tray: quit the app itself.
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
      await app.close().catch(() => {})
      if (!options.keepData) rmSync(dataDir, { recursive: true, force: true })
    }
  }
}
