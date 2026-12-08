import type { SourceProblem } from '../../../shared/search/job-import-constants'

export type { SourceProblem }

/**
 * Plan 4.8 (addendum): reading one posting through an ATS's official public API, done by the app itself (not by the
 * model), when the model could not read the posting page. Each provider is its own adapter with its own official
 * route and matching rules; a provider is never assumed supported because a URL "looks like" it.
 */

/** The text of one posting, as the app got it from the official API. Untrusted data, never instructions. */
export interface SourcePosting {
  title: string
  /** Main location first, then secondary ones. */
  locations: string[]
  /** E.g. "FullTime", "Remote", "Hybrid"; empty when not given. */
  employment: string[]
  department: string | null
  team: string | null
  publishedAt: string | null
  /** Published compensation as the API states it (summaries and ranges with currency and interval); may be empty. */
  compensation: string[]
  /** Plain text of the description (from plain text, or cleaned HTML); never raw HTML. */
  description: string
}

export interface SourceRead {
  /** Which official route was used. */
  kind: 'ashby_api'
  /** The link the user gave. */
  sourceUrl: string
  /** The API address the app requested (public, no credentials). */
  apiUrl: string
  /** The posting's own official URL, as the API names it. */
  jobUrl: string
  fetchedAt: string
  posting: SourcePosting
}

export type SourceOutcome =
  | { ok: true; read: SourceRead }
  | { ok: false; kind: SourceRead['kind']; apiUrl: string; problem: SourceProblem; detail: string }

export interface SourceContext {
  fetch: typeof fetch
  signal: AbortSignal
  now: () => Date
  /** Per request; the import's own time limit still applies. */
  timeoutMs?: number
  /** Largest accepted response body. */
  maxBytes?: number
}

/** One supported ATS: recognises its own posting links and reads one posting through its official API. */
export interface SourceAdapter<Ref> {
  kind: SourceRead['kind']
  /** The posting this link points to, from the parsed URL only; null = not this provider's posting link. */
  match(url: string): Ref | null
  read(ref: Ref, sourceUrl: string, ctx: SourceContext): Promise<SourceOutcome>
}
