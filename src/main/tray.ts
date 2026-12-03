import { join } from 'node:path'
import { Menu, nativeImage, Tray } from 'electron'
import type { Language } from '../shared/types'

const LABELS = {
  en: {
    tooltip: 'Job Searcher',
    idle: 'No search running',
    running: 'Search in progress…',
    next: 'Next scheduled: {time}',
    noNext: 'No scheduled searches',
    open: 'Open Job Searcher',
    quit: 'Quit Job Searcher'
  },
  ru: {
    tooltip: 'Job Searcher',
    idle: 'Поиск не идёт',
    running: 'Идёт поиск…',
    next: 'Следующий по расписанию: {time}',
    noNext: 'Нет запусков по расписанию',
    open: 'Открыть Job Searcher',
    quit: 'Выйти из Job Searcher'
  }
} satisfies Record<Language, Record<string, string>>

export interface TrayState {
  running: boolean
  nextRunAt: string | null
  language: Language
}

/**
 * Tray icon file for this platform (made by scripts/make-tray-icon.mjs). macOS: a black template image that the
 * menu bar tints itself, @2x picked automatically. Windows/Linux: a self-coloured icon (white glyph on a blue tile),
 * since there is no template tinting and a black glyph disappears on a dark taskbar; the .ico holds 16–48 px.
 */
export function trayIconPath(resourcesDir: string, platform: NodeJS.Platform = process.platform): string {
  return join(resourcesDir, platform === 'darwin' ? 'trayTemplate.png' : 'tray.ico')
}

/**
 * Menu bar (macOS) / notification area (Windows) icon: the app keeps running, and searching on schedule, after its
 * window is closed. The context menu shows the state and opens or quits the app; on Windows a left click on the icon
 * opens the window, as users expect there (on macOS a click opens the menu).
 */
export class AppTray {
  private readonly tray: Tray
  private readonly mac = process.platform === 'darwin'

  constructor(
    resourcesDir: string,
    private readonly deps: { state(): TrayState; open(): void; quit(): void }
  ) {
    const icon = nativeImage.createFromPath(trayIconPath(resourcesDir))
    if (this.mac) icon.setTemplateImage(true)
    this.tray = new Tray(icon)
    if (!this.mac) this.tray.on('click', () => this.deps.open())
    this.refresh()
  }

  refresh(): void {
    const { running, nextRunAt, language } = this.deps.state()
    const l = LABELS[language]
    const locale = language === 'ru' ? 'ru-RU' : 'en-GB'
    const next = nextRunAt
      ? l.next.replace('{time}', new Date(nextRunAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }))
      : l.noNext
    this.tray.setToolTip(running ? `${l.tooltip} — ${l.running}` : l.tooltip)
    // A small hint next to the icon while searching; macOS only (Windows shows the state in the tooltip and menu).
    if (this.mac) this.tray.setTitle(running ? ' …' : '')
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: running ? l.running : l.idle, enabled: false },
        { label: next, enabled: false },
        { type: 'separator' },
        { label: l.open, click: () => this.deps.open() },
        { type: 'separator' },
        { label: l.quit, click: () => this.deps.quit() }
      ])
    )
  }

  destroy(): void {
    this.tray.destroy()
  }
}
