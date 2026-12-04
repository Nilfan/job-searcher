/**
 * DEMO answer for the test adapter (no Codex call), in the grouped format of plan 9.3: a few lines of the resume sent
 * in the prompt without years and contacts, marked as DEMO. Never used with the real adapter.
 */
export function demoResumeSummaryAnswer(prompt: string): string {
  const resume = /<<<RESUME\n([\s\S]*?)\nRESUME>>>/.exec(prompt)?.[1] ?? ''
  const lines = resume
    .split('\n')
    .map((l) =>
      l
        .replace(/,?\s*\b(?:19|20)\d{2}\b\s*[–-]?\s*(?:\b(?:19|20)\d{2}\b)?/g, '')
        .replace(/\s+:/g, ':')
        .trim()
    )
    .filter((l) => l && !l.includes('@'))
    .slice(0, 4)
  return JSON.stringify({
    summary: [
      'DEMO: made by the test adapter; Codex was not called.',
      'Practical work',
      ...lines.map((l) => `- ${l}`)
    ].join('\n'),
    omitted: ['DEMO: employment dates', 'DEMO: contact details']
  })
}
