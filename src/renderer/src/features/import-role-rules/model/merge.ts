import { ruleItemKey } from '@contract/search/resume-roles'
import type { CriteriaDraft } from '@/entities/profile'

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** True when the list (one item per line) already holds this item (case, spacing and edge punctuation ignored). */
export function hasRuleItem(text: string, item: string): boolean {
  const key = ruleItemKey(item)
  return lines(text).some((l) => ruleItemKey(l) === key)
}

/** Adds the items that are new to a list, keeping the existing lines and their order. */
function addLines(text: string, items: string[]): { text: string; added: number } {
  const seen = new Set(lines(text).map(ruleItemKey))
  const fresh: string[] = []
  for (const raw of items) {
    const item = raw.trim().replace(/\s+/g, ' ')
    const key = ruleItemKey(item)
    if (!key || seen.has(key)) continue
    seen.add(key)
    fresh.push(item)
  }
  if (!fresh.length) return { text, added: 0 }
  const base = text.replace(/\s+$/, '')
  return { text: base ? `${base}\n${fresh.join('\n')}` : fresh.join('\n'), added: fresh.length }
}

/**
 * Plan 9.3: puts confirmed roles into Target roles and technologies into the stack rule of the page draft. Existing
 * values stay, duplicates are skipped; nothing is saved here (the page's Save does that).
 */
export function addRuleItems(
  draft: CriteriaDraft,
  roles: string[],
  stack: string[]
): { criteria: CriteriaDraft; added: { roles: number; stack: number } } {
  const r = addLines(draft.hard.targetRoles, roles)
  const s = addLines(draft.hard.requiredFrameworksAnyOf, stack)
  return {
    criteria: { ...draft, hard: { ...draft.hard, targetRoles: r.text, requiredFrameworksAnyOf: s.text } },
    added: { roles: r.added, stack: s.added }
  }
}
