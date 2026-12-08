import type { JobImportAnswer } from '../../shared/search/job-import'
import type { JobFinding } from '../../shared/search/result'

/**
 * DEMO answer of adding a job by URL, for the test adapter (no model call, no web). The link decides the case, so
 * every outcome can be tried in demo mode:
 * - a path ending in /careers or /jobs (a list) → "not_a_job";
 * - a host or path with "unavailable" → "unavailable";
 * - a path with "closed" → a closed posting; with "mismatch" → a posting that breaks a hard rule;
 * - anything else → one open posting at that link, with clearly marked demo data.
 */
export function demoJobImportAnswer(prompt: string, firstPrompt = prompt): string {
  const url = /<<<URL\n([\s\S]*?)\nURL>>>/.exec(firstPrompt)?.[1]?.trim() ?? 'https://demo.invalid/jobs/1'
  const countries = (/Countries \(judge each separately\): (.*)/.exec(firstPrompt)?.[1] ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== 'not specified')
  const now =
    /checkedAt = (\S+)\./.exec(prompt)?.[1] ?? /checkedAt = (\S+)\./.exec(firstPrompt)?.[1] ?? new Date().toISOString()
  const path = (() => {
    try {
      const u = new URL(url)
      return { host: u.hostname, path: u.pathname.replace(/\/+$/, '').toLowerCase() }
    } catch {
      return { host: '', path: '' }
    }
  })()
  const answer = (a: Omit<JobImportAnswer, 'notes' | 'pagesRead'>): string =>
    JSON.stringify({ ...a, pagesRead: [url], notes: 'DEMO: the model was not called.' })

  // Ashby (plan 4.8 addendum): the page "cannot be read"; with the text the app fetched, the posting is found.
  const fetched = /API address \(requested by the app, not by you\): (\S+)/.exec(prompt)?.[1]
  if (path.host === 'jobs.ashbyhq.com' && !fetched)
    return answer({ outcome: 'unavailable', reason: 'DEMO: the Ashby page only loads with JavaScript.', finding: null })
  if (/unavailable/.test(path.host + path.path))
    return answer({
      outcome: 'unavailable',
      reason: 'DEMO: the page answered 403 and no official copy was found.',
      finding: null
    })
  if (/\/(careers|jobs)$/.test(path.path) || path.path === '')
    return answer({ outcome: 'not_a_job', reason: 'DEMO: this is a list of jobs, not one posting.', finding: null })

  const closed = path.path.includes('closed')
  const mismatch = path.path.includes('mismatch')
  const description = /<<<DESCRIPTION\n([\s\S]*?)\nDESCRIPTION>>>/.exec(prompt)?.[1] ?? ''
  const ev = (quote: string) =>
    fetched ? [{ url: fetched, quote: description.slice(0, 40), checkedAt: now }] : [{ url, quote, checkedAt: now }]
  const slug = path.path.split('/').filter(Boolean).at(-1) ?? 'role'
  const finding: JobFinding = {
    company:
      path.host
        .replace(/^(www|jobs|careers)\./, '')
        .split('.')[0]
        .replace(/^\w/, (c) => c.toUpperCase()) + ' (DEMO)',
    companyWebsite: `https://${path.host}`,
    companyAlreadyKnown: false,
    title: mismatch ? 'Backend Engineer (DEMO)' : `Frontend Engineer — ${slug} (DEMO)`,
    url,
    atsProvider: 'other',
    atsJobId: null,
    locations: [{ text: 'Berlin, Germany (DEMO)', country: 'Germany', mode: 'hybrid' }],
    liveness: closed
      ? { status: 'closed', reason: 'DEMO: "no longer accepting applications"', evidence: ev('DEMO: Closed') }
      : { status: 'open_confirmed', reason: 'DEMO: apply form is open', evidence: ev('DEMO: Apply') },
    countryFits: countries.map((country, i) => ({
      country,
      status: i === 0 ? 'eligible' : 'unclear',
      reasons: [i === 0 ? 'DEMO: hybrid in this country' : 'DEMO: not stated for this country'],
      evidence: i === 0 ? ev('DEMO: Berlin, hybrid') : []
    })),
    workAuthorization: { status: 'not_disclosed', evidence: [] },
    salaries: [],
    techStack: mismatch ? ['Go', 'PostgreSQL (DEMO)'] : ['React', 'TypeScript (DEMO)'],
    frontendShare: mismatch
      ? { level: 'nominal', frameworks: [], evidence: ev('DEMO: Go services') }
      : { level: 'dominant', frameworks: ['React'], evidence: ev('DEMO: React and TypeScript') },
    productFit: { domain: 'DEMO domain', userScenario: null, evidence: [] },
    experienceMatch: {
      matches: [{ requirement: 'DEMO: React', candidateExperience: 'DEMO: not checked' }],
      gaps: ['DEMO: match was not checked']
    },
    posting: {
      level: 'Senior (DEMO)',
      team: 'DEMO team',
      responsibilities: ['DEMO: build the product UI'],
      conditions: ['DEMO: hybrid, 2 days in the office'],
      unknowns: ['salary']
    },
    countryTies: [],
    assessment: {
      interest: mismatch ? 'low' : 'medium',
      interestReasons: ['DEMO: estimated by the test adapter'],
      direction: { status: 'not_applicable', reason: '' },
      preferences: [],
      hardRules: [
        mismatch
          ? { rule: 'DEMO: target role', status: 'violated', reason: 'DEMO: a backend role' }
          : { rule: 'DEMO: target role', status: 'met', reason: 'DEMO: frontend role' }
      ]
    },
    suggestedBucket: 'watch',
    summary: 'DEMO: added by the test adapter. Not real information.'
  }
  return answer({ outcome: 'job', reason: 'DEMO: one posting', finding })
}

/**
 * DEMO stand-in for Ashby's public job API (demo mode never calls the real one): board "missing" is empty (as for an
 * unlisted posting); any other board lists the requested posting with clearly marked demo text, plus another role.
 */
export const demoAshbyFetch: typeof fetch = async (input) => {
  const board = /job-board\/([^?]+)/.exec(String(input))?.[1] ?? ''
  await new Promise((r) => setTimeout(r, 300))
  const jobs =
    board === 'missing'
      ? []
      : [
          {
            title: 'Frontend Engineer (DEMO via API)',
            location: 'Berlin',
            employmentType: 'FullTime',
            workplaceType: 'Hybrid',
            descriptionPlain: 'DEMO posting text from the Ashby API stand-in: build the product UI in React.',
            jobUrl: `https://jobs.ashbyhq.com/${board}/${DEMO_ASHBY_ID}`
          },
          {
            title: 'Backend Engineer (DEMO, another role)',
            descriptionPlain: 'DEMO: another role of the board.',
            jobUrl: `https://jobs.ashbyhq.com/${board}/00000000-0000-4000-8000-000000000000`
          }
        ]
  return new Response(JSON.stringify({ jobs }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/** The posting id the demo board lists. */
export const DEMO_ASHBY_ID = '0f1e2d3c-4b5a-4968-8776-655443322110'

/** The fake adapter's answers for imports: a follow-up (API text, repair) is answered with the task's first prompt. */
export function demoJobImportResponder(): (attempt: number, prompt: string) => string {
  let first = ''
  return (_attempt, prompt) => {
    if (prompt.startsWith('TASK: add one job')) first = prompt
    return demoJobImportAnswer(prompt, first || prompt)
  }
}
