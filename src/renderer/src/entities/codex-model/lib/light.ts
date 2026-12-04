import type { ModelInfo } from '@contract/types'
import { findModel } from '../model/models'

const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']
const rank = (e: string) => (EFFORT_ORDER.includes(e) ? EFFORT_ORDER.indexOf(e) : EFFORT_ORDER.length)

/**
 * A light model from the catalog by its name (mini, nano, lite, …), else the app's model. Only a suggestion for
 * short lookups (company basic information, salary): the user sees it and can change it; no model name is fixed.
 */
export function suggestLightModel(models: ModelInfo[], appModel: string | null): ModelInfo | undefined {
  return (
    models.find((m) => /\b(mini|nano|lite|light|small|fast)\b/i.test(`${m.slug} ${m.displayName}`)) ??
    findModel(models, appModel) ??
    models[0]
  )
}

/** The lowest reasoning effort the model offers. */
export function lowestEffort(model: ModelInfo | undefined): string | null {
  if (!model?.efforts.length) return null
  return [...model.efforts].sort((a, b) => rank(a.effort) - rank(b.effort))[0].effort
}
