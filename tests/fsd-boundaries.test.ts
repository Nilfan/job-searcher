import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Feature-Sliced Design import rules for the renderer (see docs/FSD-REFACTOR.md):
 * - a layer imports only from layers below it: app → pages → widgets → features → entities → shared;
 * - other slices are imported only through their public API (`@/entities/job`, `@/shared/lib`), never deeper;
 * - relative imports stay inside their own slice (`app` and `shared` count as one slice each);
 * - the main ↔ renderer contract is imported as `@contract/*`.
 */

const ROOT = resolve('src/renderer/src')
const LAYERS = ['shared', 'entities', 'features', 'widgets', 'pages', 'app'] as const
type Layer = (typeof LAYERS)[number]
/** Layers without slices: relative imports may cross their folders (`shared` segments may use each other). */
const UNSLICED: Layer[] = ['app', 'shared']

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

function imports(source: string): string[] {
  const re = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g
  return [...source.matchAll(re)].map((m) => m[1] ?? m[2])
}

/** [layer, slice] of a renderer file; for unsliced layers the slice is the layer itself. */
function unitOf(file: string): [Layer, string] {
  const [layer, slice] = relative(ROOT, file).split(sep) as [Layer, string]
  if (!LAYERS.includes(layer)) throw new Error(`${file} is outside the FSD layers`)
  return [layer, UNSLICED.includes(layer) ? layer : slice]
}

function violations(file: string, source = readFileSync(file, 'utf8')): string[] {
  const [layer, slice] = unitOf(file)
  const rank = LAYERS.indexOf(layer)
  const problems: string[] = []
  for (const spec of imports(source)) {
    if (spec.startsWith('@/')) {
      const [target, targetSlice, ...rest] = spec.slice(2).split('/') as [Layer, string, ...string[]]
      if (!LAYERS.includes(target)) problems.push(`${spec}: unknown layer`)
      else if (LAYERS.indexOf(target) >= rank) problems.push(`${spec}: ${layer} may only import layers below it`)
      else if (!targetSlice || rest.length > 0) problems.push(`${spec}: import the public API (@/${target}/<slice>)`)
    } else if (spec.startsWith('.')) {
      const path = resolve(dirname(file), spec)
      if (!path.startsWith(ROOT + sep)) {
        problems.push(`${spec}: leaves the renderer; use @contract/* for src/shared`)
        continue
      }
      const [targetLayer, targetSlice] = unitOf(path)
      if (targetLayer !== layer || targetSlice !== slice) problems.push(`${spec}: relative import out of ${slice}`)
    }
  }
  return problems.map((p) => `${relative(ROOT, file)} → ${p}`)
}

describe('renderer follows Feature-Sliced Design', () => {
  it('imports respect layers, slices and public APIs', () => {
    expect(files(ROOT).flatMap((f) => violations(f))).toEqual([])
  })

  it('every slice (and every shared segment) has a public index.ts', () => {
    const missing = LAYERS.filter((l) => l !== 'app').flatMap((layer) =>
      readdirSync(join(ROOT, layer))
        .filter((slice) => statSync(join(ROOT, layer, slice)).isDirectory())
        .filter((slice) => !existsSync(join(ROOT, layer, slice, 'index.ts')))
        .map((slice) => `${layer}/${slice}`)
    )
    expect(missing).toEqual([])
  })

  it('the check rejects upward, deep, cross-slice and out-of-renderer imports', () => {
    const file = join(ROOT, 'entities', 'job', 'model', 'jobs.ts')
    const check = (line: string) => violations(file, line)
    expect(check("import { useSession } from '@/entities/session'")).toHaveLength(1) // same layer
    expect(check("import { JobsTable } from '@/widgets/jobs-table'")).toHaveLength(1) // upward
    expect(check("import { createStore } from '@/shared/lib/store'")).toHaveLength(1) // past the public API
    expect(check("import { x } from '../../session/model/session'")).toHaveLength(1) // relative, other slice
    expect(check("import type { JobRow } from '../../../../../shared/types'")).toHaveLength(1) // contract by path
    expect(check("import { createStore } from '@/shared/lib'")).toEqual([])
    expect(check("import type { JobRow } from '@contract/types'")).toEqual([])
    expect(check("import { JobDetails } from '../ui/JobDetails'")).toEqual([])
  })
})
