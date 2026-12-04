/**
 * Plan 9.2: what the search prompt is made of. Builds the prompt of the first batch for an EXAMPLE request of a
 * realistic shape (made-up resume, companies, stored roles, preferences and history; nothing from the app's
 * database) and prints the size of every section, the share of JSON indentation, the output schema and the prompt
 * of a later batch. No Codex call, no plan usage. Sizes are characters; tokens depend on the model and the language.
 *
 * Usage: npm run search:prompt-size [-- --summary-chars 1500]
 */
import { DEFAULT_CRITERIA } from '../src/main/search/defaults'
import { DEFAULT_MAX_BATCHES, buildNextBatchPrompt, buildSearchPrompt } from '../src/main/search/prompt'
import type { SearchRequest } from '../src/shared/search/request'
import { searchResultJsonSchema } from '../src/shared/search/result'

const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? Number(process.argv[i + 1]) : null
}

/** An example resume of about 3,800 characters: seven positions with stack and achievements. */
function exampleResume(): string {
  const position = (n: number) =>
    [
      `Senior Frontend Engineer — Example Company ${n} (${2010 + n * 2}–${2012 + n * 2})`,
      'Product: analytics dashboards for B2B customers; team of 8 engineers.',
      '- Built a data grid with virtual scrolling, column grouping and inline editing (React, TypeScript).',
      '- Designed the charting layer on D3 and canvas for large time series.',
      '- Led the migration from a legacy bundler to Vite; build time down by 60%.',
      '- Mentored two engineers; ran front-end interviews.',
      'Stack: React, TypeScript, Redux Toolkit, D3, Jest, Playwright, Node.js, PostgreSQL.'
    ].join('\n')
  return [
    'Example Person — Senior Frontend Engineer',
    'example@example.invalid · +00 000 000 · Berlin, Germany',
    'Summary: frontend engineer with long experience in data-heavy product interfaces.',
    ...Array.from({ length: 7 }, (_, i) => position(i + 1)),
    'Education: MSc Computer Science.',
    'Languages: English (C1), German (B1).',
    'Hobbies: chess, hiking.'
  ].join('\n\n')
}

function request(resume: string): SearchRequest {
  const now = '2026-12-04T10:00:00.000Z'
  return {
    resume: { fileName: 'resume.pdf', edited: false, text: resume },
    preferences: {
      countries: ['DE', 'NL', 'AM'],
      minSalary: 90000,
      currency: 'EUR',
      wishes: 'Product companies, complex UI, small teams, remote-friendly.'
    },
    criteria: DEFAULT_CRITERIA,
    companies: Array.from({ length: 40 }, (_, i) => ({
      name: `Example Company ${i + 1}`,
      status: i % 10 === 0 ? 'rejected' : 'known'
    })),
    seenJobs: Array.from({ length: 150 }, (_, i) => ({
      company: `Example Company ${(i % 40) + 1}`,
      title: 'Senior Frontend Engineer',
      url: `https://jobs.example.invalid/company-${(i % 40) + 1}/${1000 + i}`,
      atsJobId: `job-${1000 + i}`
    })),
    signals: {
      company: Array.from({ length: 5 }, (_, i) => ({
        origin: 'model' as const,
        text: `Example company preference ${i + 1}: products with complex data interfaces`,
        direction: 'more' as const,
        tentative: false
      })),
      job: Array.from({ length: 4 }, (_, i) => ({
        origin: 'user' as const,
        text: `Example job preference ${i + 1}: owns a product area end to end`,
        direction: 'more' as const,
        tentative: false
      }))
    },
    areas: Array.from({ length: 3 }, (_, i) => ({
      name: `Example area ${i + 1}`,
      description: 'Tools for engineers',
      examples: ['tracing UI', 'log search']
    })),
    direction: { mode: 'auto', text: '' },
    history: Array.from({ length: 5 }, (_, i) => ({
      at: now,
      mode: 'auto',
      text: '',
      done: {
        directions: [
          { text: `Example direction ${i + 1}`, outcome: 'exhausted', reason: 'Nothing more within the rules' }
        ],
        queries: Array.from({ length: 12 }, (_, q) => `example query ${q + 1} senior frontend react berlin`),
        employers: Array.from({ length: 20 }, (_, e) => `Example Employer ${e + 1}`)
      }
    })),
    params: {
      now,
      timezone: 'Europe/Berlin',
      maxJobs: 5,
      maxRejected: 15,
      language: 'en',
      maxBatches: DEFAULT_MAX_BATCHES
    }
  }
}

const fmt = (n: number) => n.toLocaleString('en-GB').padStart(8)
const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`.padStart(5)

/** Sections of the prompt by their "# " headings (the text before the first heading is "Intro"). */
function sections(prompt: string): [string, number][] {
  const out: [string, number][] = []
  let title = 'Intro'
  let size = 0
  for (const line of prompt.split('\n')) {
    if (line.startsWith('# ')) {
      out.push([title, size])
      title = line.slice(2, 60)
      size = 0
    }
    size += line.length + 1
  }
  out.push([title, size])
  return out
}

/** Characters inside ```json blocks, and how many of them are indentation and line breaks. */
function jsonOverhead(prompt: string): { json: number; compact: number } {
  let json = 0
  let compact = 0
  for (const m of prompt.matchAll(/```json\n([\s\S]*?)\n```/g)) {
    json += m[1].length
    compact += JSON.stringify(JSON.parse(m[1])).length
  }
  return { json, compact }
}

const full = exampleResume()
const summaryChars = arg('--summary-chars') ?? Math.round(full.length * 0.25)
const prompt = buildSearchPrompt(request(full))
const withSummary = buildSearchPrompt(request(full.slice(0, summaryChars)))
const schema = JSON.stringify(searchResultJsonSchema()).length
const next = buildNextBatchPrompt({
  n: 2,
  maxBatches: DEFAULT_MAX_BATCHES,
  remaining: 4,
  maxJobs: 5,
  accepted: [
    { company: 'Example Company 1', title: 'Senior Frontend Engineer', url: 'https://jobs.example.invalid/1' }
  ],
  directions: [{ text: 'Example direction', path: 'jobs_to_employers', outcome: 'productive' }],
  next: 'Example next step',
  now: '2026-12-04T10:00:00.000Z'
})

console.log('EXAMPLE request (made-up data). Characters, not tokens.\n')
console.log('First batch prompt, by section:')
for (const [title, size] of sections(prompt).sort((a, b) => b[1] - a[1]))
  console.log(`${fmt(size)} ${pct(size, prompt.length)}  ${title}`)
console.log(`${fmt(prompt.length)}  100%  total`)
const { json, compact } = jsonOverhead(prompt)
console.log(
  `\nJSON data blocks: ${fmt(json).trim()} chars; compact JSON would be ${fmt(compact).trim()} (−${fmt(json - compact).trim()}, ${pct(json - compact, prompt.length).trim()} of the prompt)`
)
console.log(`Output schema sent with every ask: ${fmt(schema).trim()} chars (compact JSON)`)
console.log(`Later batch prompt (batch 2): ${fmt(next.length).trim()} chars`)
console.log(
  `\nResume ${full.length} chars → summary of ${summaryChars} chars: first prompt ${prompt.length} → ${withSummary.length} (−${pct(prompt.length - withSummary.length, prompt.length).trim()})`
)
