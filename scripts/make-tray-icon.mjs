/**
 * Generates the tray icon: a briefcase with a check mark ("a fitting job was found"), chosen in plan 7.3.
 *
 * - macOS menu bar: "template" PNGs, black + alpha only, so macOS tints them for light and dark menu bars.
 *   → resources/trayTemplate.png (16 px), resources/trayTemplate@2x.png (32 px)
 * - Windows notification area: there is no template tinting, so the same glyph is white on a blue rounded tile,
 *   readable on light and dark taskbars. One .ico with every size Windows picks at 100–200 % scaling.
 *   → resources/tray.ico (16, 20, 24, 32, 40, 48 px)
 *
 * Usage: node scripts/make-tray-icon.mjs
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

/** RGBA PNG; `rgbaAt(x, y)` returns [r, g, b, a] in 0..255. */
function png(size, rgbaAt) {
  const rows = []
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4) // filter byte 0 + RGBA
    for (let x = 0; x < size; x++) row.set(rgbaAt(x, y), 1 + x * 4)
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

/** ICO holding PNG images (supported since Windows Vista). */
function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + 16 * images.length
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size
    e[1] = size >= 256 ? 0 : size
    e.writeUInt16LE(1, 4) // colour planes
    e.writeUInt16LE(32, 6) // bits per pixel
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    return e
  })
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)])
}

/** Distance from a point to a segment (round caps). */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Signed distance to a rounded box centred at (cx, cy) with half sizes hw, hh and corner radius r. */
function roundBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r)
  const qy = Math.abs(py - cy) - (hh - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/**
 * The glyph in a 16×16 design grid (same as the SVG concept E): body outline, handle above it, check inside.
 * Stroke 1.5, check 1.6, round caps and joins.
 */
function glyph(x, y) {
  // Outer edges of the straight strokes sit on whole pixels at 16 px (1x) and 32 px (@2x), so they stay crisp:
  // body 1..15 × 4..14, handle 5..11 from y = 2.
  const body = Math.abs(roundBox(x, y, 8, 9, 6.25, 4.25, 1.8)) <= 0.75
  const handle = y < 4.75 && Math.abs(roundBox(x, y, 8, 4.875, 2.25, 2.125, 1.1)) <= 0.75
  const check = Math.min(segDist(x, y, 5.3, 9.1, 7.2, 11), segDist(x, y, 7.2, 11, 10.7, 7.4)) <= 0.8
  return body || handle || check
}

/** Renders a 16-grid shape at `size` px with 6×6 supersampling; `colorAt` gives [r,g,b,a] for a grid point. */
function render(size, colorAt) {
  const scale = 16 / size
  const ss = 6
  return png(size, (px, py) => {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let i = 0; i < ss; i++)
      for (let j = 0; j < ss; j++) {
        const [cr, cg, cb, ca] = colorAt((px + (i + 0.5) / ss) * scale, (py + (j + 0.5) / ss) * scale)
        r += cr * ca // premultiplied
        g += cg * ca
        b += cb * ca
        a += ca
      }
    if (a === 0) return [0, 0, 0, 0]
    return [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round((a / (ss * ss)) * 255)]
  })
}

/** macOS template: black glyph, transparent elsewhere. */
const template = (x, y) => (glyph(x, y) ? [0, 0, 0, 1] : [0, 0, 0, 0])

/** Windows: white glyph (scaled to 72 %) on the app's accent blue (#3b82f6) rounded tile. */
const ACCENT = [0x3b, 0x82, 0xf6]
const GLYPH_SCALE = 0.72
function tile(x, y) {
  const gx = 8 + (x - 8) / GLYPH_SCALE
  const gy = 8 + (y - 8) / GLYPH_SCALE
  if (glyph(gx, gy)) return [255, 255, 255, 1]
  if (roundBox(x, y, 8, 8, 8, 8, 3.4) <= 0) return [...ACCENT, 1]
  return [0, 0, 0, 0]
}

mkdirSync('resources', { recursive: true })
writeFileSync('resources/trayTemplate.png', render(16, template))
writeFileSync('resources/trayTemplate@2x.png', render(32, template))
writeFileSync('resources/tray.ico', ico([16, 20, 24, 32, 40, 48].map((size) => ({ size, data: render(size, tile) }))))
console.log('wrote resources/trayTemplate.png, resources/trayTemplate@2x.png, resources/tray.ico')
