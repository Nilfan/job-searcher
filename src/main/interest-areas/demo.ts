/**
 * DEMO answer for the test adapter (no Codex call). Quotes the first words of the resume or wishes sent in the
 * prompt, so the app's quote check passes, and marks every text as DEMO. Never used with the real adapter.
 */
export function demoAreaSuggestAnswer(prompt: string): string {
  const pick = (label: string) => new RegExp(`<<<${label}\\n([\\s\\S]*?)\\n${label}>>>`).exec(prompt)?.[1] ?? ''
  const source = pick('RESUME') || pick('WISHES') || pick('PREFERRED_ROLES') || pick('INTERESTING_DOMAINS')
  const quote = source.split(/\s+/).filter(Boolean).slice(0, 4).join(' ')
  const saved = new Set(
    pick('SAVED_AREAS')
      .split('\n')
      .map((s) => s.trim().toLowerCase())
  )
  if (!quote) return JSON.stringify({ suggestions: [], missing: ['DEMO: add a resume or wishes'] })
  const all = [
    { name: 'DEMO: Developer tools', examples: ['IDE plugins', 'CI dashboards'] },
    { name: 'DEMO: Observability', examples: ['Tracing UI', 'Log search'] },
    { name: 'DEMO: Analytics tools', examples: ['Report builders', 'Data exploration'] }
  ]
  return JSON.stringify({
    suggestions: all
      .filter((s) => !saved.has(s.name.toLowerCase()))
      .map((s) => ({ ...s, basis: 'DEMO: made by the test adapter; Codex was not called.', quote })),
    missing: []
  })
}
