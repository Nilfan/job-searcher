import { countryName } from '../../shared/search/countries'
import { usedAreas, type LaunchParams } from '../../shared/search/launch'
import type { RunPlan } from '../../shared/types'

const MAX_EXAMPLE_QUERIES = 4
const MAX_PREVIOUS = 3

/**
 * Stage 6 (plan 6.1): the short plan of a run, made by the app from the confirmed snapshot, without a model call.
 * It is what the run intends; the batches record what was really done. In automatic mode the directions are
 * left to the model (and recorded by the batches), so the plan names none.
 */
export function runPlan(params: LaunchParams, maxBatches: number): RunPlan {
  const automatic = params.direction.mode === 'auto'
  // Plan 7.14: no direction for this run; the plan names none and does not claim the model picks some.
  const free = params.direction.mode === 'free'
  const directions =
    params.direction.mode === 'custom'
      ? [params.direction.text.trim()].filter(Boolean)
      : params.direction.mode === 'choose'
        ? params.direction.picked.map((i) => params.direction.options[i]?.title ?? '').filter(Boolean)
        : []

  // Example queries: what to look for (direction, areas or preferred roles) × where (the first countries).
  const what = [...directions, ...usedAreas(params).map((a) => a.name), ...params.criteria.hard.targetRoles].filter(
    Boolean
  )
  const roles = params.criteria.hard.targetRoles[0] ?? ''
  const where = params.countries.slice(0, 2).map((c) => countryName(c, 'en'))
  const exampleQueries: string[] = []
  for (const w of what.length ? what : [roles || 'frontend engineer'])
    for (const c of where.length ? where : [''])
      if (exampleQueries.length < MAX_EXAMPLE_QUERIES)
        exampleQueries.push([w, w === roles ? '' : roles, c].filter(Boolean).join(' '))

  const previous = params.history.include
    ? params.history.items.slice(0, MAX_PREVIOUS).map((h) => ({
        at: h.at,
        directions: h.done?.directions.map((d) => d.text) ?? (h.text ? h.text.split('\n') : []),
        exhausted: h.done?.directions.filter((d) => d.outcome === 'exhausted').map((d) => d.text) ?? [],
        queries: h.done?.queries.length ?? 0
      }))
    : []

  return {
    directions,
    automatic,
    ...(free ? { free: true } : {}),
    paths: ['jobs_to_employers', 'companies_to_roles'],
    exampleQueries: [...new Set(exampleQueries)],
    sources: ['web_search'],
    maxBatches,
    maxJobs: params.maxJobs,
    previous
  }
}
