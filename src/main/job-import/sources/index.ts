import { ashbySource } from './ashby'
import type { SourceContext, SourceOutcome } from './types'

export type { SourceContext, SourceOutcome, SourcePosting, SourceProblem, SourceRead } from './types'

/** The supported official routes, tried in order; the first adapter whose `match` accepts the link reads it. */
export const SOURCE_ADAPTERS = [ashbySource] as const

/** Reads the posting of a link through its provider's official API; null = no supported provider for this link. */
export async function readOfficialSource(url: string, ctx: SourceContext): Promise<SourceOutcome | null> {
  for (const adapter of SOURCE_ADAPTERS) {
    const ref = adapter.match(url)
    if (ref) return adapter.read(ref, url, ctx)
  }
  return null
}

/** Which official route a link has, from the parsed URL only; null = none supported. */
export function officialRoute(url: string): (typeof SOURCE_ADAPTERS)[number]['kind'] | null {
  return SOURCE_ADAPTERS.find((a) => a.match(url) !== null)?.kind ?? null
}
