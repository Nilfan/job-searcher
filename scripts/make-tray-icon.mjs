/**
 * Generates the macOS menu bar icon (a magnifying glass) as "template" PNGs:
 * black + alpha only, so macOS tints it for light and dark menu bars.
 * Usage: node scripts/make-tray-icon.mjs  → resources/trayTemplate.png, resources/trayTemplate@2x.png
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

function png(size, alphaAt) {
  const rows = []
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4) // filter byte 0 + RGBA
    for (let x = 0; x < size; x++) row[1 + x * 4 + 3] = Math.round(alphaAt(x, y) * 255)
    rows.push(row)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** Distance from point to segment. */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Shape in a 16×16 design grid; supersampled 6×6 per pixel for smooth edges. */
function inside(x, y) {
  const ring = Math.abs(Math.hypot(x - 6.6, y - 6.6) - 4.4) <= 0.85
  const handle = segDist(x, y, 9.9, 9.9, 14, 14) <= 1.15
  return ring || handle
}

function render(size) {
  const scale = 16 / size
  const ss = 6
  return png(size, (px, py) => {
    let hit = 0
    for (let i = 0; i < ss; i++)
      for (let j = 0; j < ss; j++) if (inside((px + (i + 0.5) / ss) * scale, (py + (j + 0.5) / ss) * scale)) hit++
    return hit / (ss * ss)
  })
}

mkdirSync('resources', { recursive: true })
writeFileSync('resources/trayTemplate.png', render(16))
writeFileSync('resources/trayTemplate@2x.png', render(32))
console.log('wrote resources/trayTemplate.png, resources/trayTemplate@2x.png')
