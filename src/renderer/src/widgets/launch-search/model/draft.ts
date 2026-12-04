import type { LaunchBlock, LaunchChange, LaunchParams } from '@contract/search/launch'

/** The fields of the draft that each block of the dialog edits; "Reset block" copies them from the saved values. */
const FIELDS: Record<LaunchBlock, (keyof LaunchParams)[]> = {
  run: ['maxJobs', 'model', 'effort', 'language'],
  direction: ['direction'],
  resume: ['resume'],
  wishes: ['countries', 'minSalary', 'currency', 'wishes'],
  rules: ['criteria'],
  companies: ['companies'],
  companyPreferences: ['companyPreferences'],
  jobPreferences: ['jobPreferences'],
  areas: ['areas'],
  history: ['seenJobs', 'history']
}

export function resetBlock(draft: LaunchParams, saved: LaunchParams, block: LaunchBlock): LaunchParams {
  const next = { ...draft } as Record<keyof LaunchParams, unknown>
  for (const f of FIELDS[block]) next[f] = structuredClone(saved[f])
  return next as unknown as LaunchParams
}

/** After a block was written to the settings, the fresh saved values become the draft of that block. */
export function takeSavedBlock(draft: LaunchParams, saved: LaunchParams, block: LaunchBlock): LaunchParams {
  return resetBlock(draft, saved, block)
}

export function changesOf(changes: LaunchChange[], block: LaunchBlock): LaunchChange[] {
  return changes.filter((c) => c.block === block)
}

/** The direction mode or texts differ from the defaults: counts as unsaved work when the dialog is closed. */
export function directionTouched(draft: LaunchParams): boolean {
  const d = draft.direction
  return d.mode !== 'auto' || d.text.trim() !== '' || d.options.length > 0
}

/**
 * Plan 9.1: a draft parked to create the summary on About me gets the summary as saved now (made, edited or removed
 * meanwhile); the full text and the chosen variant keep their edits. Without a saved summary the variant is "full".
 */
export function withSavedSummary(draft: LaunchParams, saved: LaunchParams): LaunchParams {
  if (!draft.resume || !saved.resume) return draft
  const summary = saved.resume.summary ? structuredClone(saved.resume.summary) : null
  return { ...draft, resume: { ...draft.resume, summary, variant: summary ? draft.resume.variant : 'full' } }
}
