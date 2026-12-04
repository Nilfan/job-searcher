import type { ModelInfo } from '@contract/types'
import { findModel } from '../model/models'

const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']
const rank = (e: string) => (EFFORT_ORDER.includes(e) ? EFFORT_ORDER.indexOf(e) : EFFORT_ORDER.length)
const LIGHT = /\b(mini|nano|lite|light|small|fast)\b/i

/**
 * A light model from the catalog by its name (mini, nano, lite, …), else the app's model. Only a suggestion for
 * short lookups (company basic information, salary): the user sees it and can change it; no model name is fixed.
 */
export function suggestLightModel(models: ModelInfo[], appModel: string | null): ModelInfo | undefined {
  return models.find((m) => LIGHT.test(`${m.slug} ${m.displayName}`)) ?? findModel(models, appModel) ?? models[0]
}

/**
 * Plan 9.1: a stronger model to offer for careful work (a resume summary): the first model of the catalog that is not
 * a light one, else the first. Only offered: the user picks it explicitly; nothing switches by itself.
 */
export function suggestStrongModel(models: ModelInfo[]): ModelInfo | undefined {
  return models.find((m) => !LIGHT.test(`${m.slug} ${m.displayName}`)) ?? models[0]
}

/** The highest reasoning effort the model offers. */
export function highestEffort(model: ModelInfo | undefined): string | null {
  if (!model?.efforts.length) return null
  // An effort the app does not know is never taken for the highest.
  const known = model.efforts.filter((e) => EFFORT_ORDER.includes(e.effort))
  if (!known.length) return null
  return [...known].sort((a, b) => rank(b.effort) - rank(a.effort))[0].effort
}

/** The lowest reasoning effort the model offers. */
export function lowestEffort(model: ModelInfo | undefined): string | null {
  if (!model?.efforts.length) return null
  return [...model.efforts].sort((a, b) => rank(a.effort) - rank(b.effort))[0].effort
}
