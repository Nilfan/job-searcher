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

/** Menu bar icon: the app keeps running (and searching on schedule) after its window is closed. */
export class AppTray {
  private readonly tray: Tray

  constructor(
    iconPath: string,
    private readonly deps: { state(): TrayState; open(): void; quit(): void }
  ) {
    const icon = nativeImage.createFromPath(iconPath) // picks @2x automatically; "Template" = tinted by macOS
    icon.setTemplateImage(true)
    this.tray = new Tray(icon)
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
    this.tray.setTitle(running ? ' …' : '') // a small hint next to the icon while searching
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
