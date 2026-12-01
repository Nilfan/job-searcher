import type { ModelInfo } from '../shared/types'
import { runCodex } from './codex-cli'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Parses the output of `codex debug models`: keeps models meant for a picker (`visibility: "list"`),
 * ordered by Codex priority. Unknown or malformed entries are skipped, not trusted.
 */
export function parseModelCatalog(raw: unknown): ModelInfo[] {
  const list = isRecord(raw) && Array.isArray(raw.models) ? raw.models : []
  const models: (ModelInfo & { priority: number })[] = []
  for (const m of list) {
    if (!isRecord(m) || typeof m.slug !== 'string' || m.visibility !== 'list') continue
    const efforts = Array.isArray(m.supported_reasoning_levels)
      ? m.supported_reasoning_levels.flatMap((l) =>
          isRecord(l) && typeof l.effort === 'string'
            ? [{ effort: l.effort, description: typeof l.description === 'string' ? l.description : '' }]
            : []
        )
      : []
    models.push({
      slug: m.slug,
      displayName: typeof m.display_name === 'string' ? m.display_name : m.slug,
      description: typeof m.description === 'string' ? m.description : '',
      defaultEffort: typeof m.default_reasoning_level === 'string' ? m.default_reasoning_level : null,
      efforts,
      priority: typeof m.priority === 'number' ? m.priority : Number.MAX_SAFE_INTEGER
    })
  }
  return models.sort((a, b) => a.priority - b.priority).map(({ priority: _, ...model }) => model)
}

/** Model catalog as seen by Codex for the app's own login (it may differ by plan). */
export async function listModels(codexHome: string): Promise<ModelInfo[]> {
  const run = await runCodex(['debug', 'models'], codexHome, 30_000)
  if (run.code !== 0) throw new Error(run.stderr.trim() || 'codex debug models failed')
  return parseModelCatalog(JSON.parse(run.stdout))
}
