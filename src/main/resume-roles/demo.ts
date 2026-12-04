/**
 * DEMO answer for the test adapter (no Codex call): known technology names found in the resume sent in the prompt,
 * and the first line as a role. Quotes are taken from the resume, so the app's check passes. Never used with the real
 * adapter.
 */
export function demoRoleImportAnswer(prompt: string): string {
  const resume = /<<<RESUME\n([\s\S]*?)\nRESUME>>>/.exec(prompt)?.[1] ?? ''
  const known = ['React', 'TypeScript', 'Vue', 'Angular', 'Node.js', 'D3', 'GraphQL', 'Nx']
  const stack = known.filter((t) => resume.includes(t)).map((t, i) => ({ name: t, quote: t, core: i < 2 }))
  const role = /(Senior |Lead |Staff )?(Frontend|Front-end|Fullstack|Software) (Engineer|Developer)/.exec(resume)?.[0]
  return JSON.stringify({ roles: role ? [{ name: role, quote: role }] : [], stack })
}
