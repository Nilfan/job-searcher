import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// tray.ts imports Electron's main-process API; only the pure path helper is tested here.
vi.mock('electron', () => ({ Menu: {}, nativeImage: {}, Tray: class {} }))
const { trayIconPath } = await import('../src/main/tray')

const RESOURCES = join(__dirname, '..', 'resources')

/** Sizes and embedded PNG sizes of an .ico file. */
function readIco(buf: Buffer): { size: number; pngSize: number }[] {
  expect(buf.readUInt16LE(0)).toBe(0)
  expect(buf.readUInt16LE(2)).toBe(1) // icon
  const count = buf.readUInt16LE(4)
  return Array.from({ length: count }, (_, i) => {
    const e = 6 + i * 16
    const offset = buf.readUInt32LE(e + 12)
    expect(buf.subarray(offset, offset + 8).toString('hex')).toBe('89504e470d0a1a0a') // PNG inside
    return { size: buf[e] || 256, pngSize: buf.readUInt32BE(offset + 16) }
  })
}

describe('tray icon (plan 7.3)', () => {
  it('uses the template image on macOS and the self-coloured .ico elsewhere', () => {
    expect(trayIconPath('/r', 'darwin')).toBe(join('/r', 'trayTemplate.png'))
    expect(trayIconPath('/r', 'win32')).toBe(join('/r', 'tray.ico'))
    expect(trayIconPath('/r', 'linux')).toBe(join('/r', 'tray.ico'))
  })

  it('ships a Windows .ico with every size used at 100–200 % scaling', () => {
    const entries = readIco(readFileSync(join(RESOURCES, 'tray.ico')))
    expect(entries.map((e) => e.size)).toEqual([16, 20, 24, 32, 40, 48])
    for (const e of entries) expect(e.pngSize).toBe(e.size)
  })

  it('ships the macOS template at 1x and @2x', () => {
    const w = (f: string) => readFileSync(join(RESOURCES, f)).readUInt32BE(16)
    expect(w('trayTemplate.png')).toBe(16)
    expect(w('trayTemplate@2x.png')).toBe(32)
  })
})
