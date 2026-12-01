import type { Codex, ThreadOptions } from '@openai/codex-sdk'
import { appError, type ProgressKey } from '../../shared/errors'
import type { JobFinding, SearchResult } from '../../shared/search/result'

export type ProgressFn = (key: ProgressKey, detail?: string) => void

/** One research conversation. A search run uses one session: the main ask, plus at most one repair ask. */
export interface ResearchSession {
  ask(
    prompt: string,
    outputSchema: Record<string, unknown>,
    signal: AbortSignal,
    onProgress: ProgressFn
  ): Promise<string>
}

/**
 * What a session may reach. "live": web search (the job search). "off": no web search, no network, no MCP
 * tools — the model sees only the data in the prompt (e.g. building preferences from the user's own ratings).
 * "off" is enforced by the thread configuration and checked again on every event, not only asked in the prompt.
 */
export interface SessionOptions {
  web: 'live' | 'off'
  /** Model for this session only (e.g. a light model for company basic information); omitted = the app's model. */
  model?: string | null
  /** Reasoning effort for this session only; omitted = the app's setting. */
  effort?: string | null
}

export interface ResearchAdapter {
  readonly name: 'codex' | 'fake'
  startSession(options: SessionOptions): ResearchSession
}

/** Thread settings that switch off every way to fetch outside data. Applied last, over the base options. */
export const OFFLINE_THREAD_OPTIONS = {
  webSearchMode: 'disabled',
  webSearchEnabled: false,
  networkAccessEnabled: false,
  sandboxMode: 'read-only'
} as const satisfies ThreadOptions

/** Thread options for a session: the app's base options, plus the offline lock when web is off. */
export function sessionThreadOptions(base: ThreadOptions, options: SessionOptions): ThreadOptions {
  const chosen: ThreadOptions = { ...base }
  // A session-level choice replaces the app's model and effort together: an effort belongs to its model.
  if (options.model) {
    chosen.model = options.model
    chosen.modelReasoningEffort = (options.effort ?? undefined) as ThreadOptions['modelReasoningEffort']
  } else if (options.effort) chosen.modelReasoningEffort = options.effort as ThreadOptions['modelReasoningEffort']
  return options.web === 'off' ? { ...chosen, ...OFFLINE_THREAD_OPTIONS } : chosen
}

/** Real research through the official Codex SDK (ChatGPT plan). A new thread per run: no memory of earlier runs. */
export class CodexResearchAdapter implements ResearchAdapter {
  readonly name = 'codex'

  constructor(
    private readonly codex: Codex,
    private readonly threadOptions: () => ThreadOptions
  ) {}

  startSession(options: SessionOptions): ResearchSession {
    const thread = this.codex.startThread(sessionThreadOptions(this.threadOptions(), options))
    const offline = options.web === 'off'
    return {
      async ask(prompt, outputSchema, signal, onProgress) {
        const { events } = await thread.runStreamed(prompt, { outputSchema, signal })
        let final = ''
        for await (const event of events) {
          // Second line of defence: an offline task that still reaches outside data fails instead of using it.
          if (
            offline &&
            (event.type === 'item.started' || event.type === 'item.completed') &&
            (event.item.type === 'web_search' ||
              event.item.type === 'mcp_tool_call' ||
              event.item.type === 'command_execution')
          )
            throw appError('offlineToolUsed', event.item.type)
          if (event.type === 'item.completed' && event.item.type === 'agent_message') final = event.item.text
          else if (event.type === 'item.started' && event.item.type === 'web_search' && event.item.query)
            onProgress('webSearch', event.item.query)
          else if (event.type === 'item.completed' && event.item.type === 'web_search' && event.item.query)
            onProgress('opened', event.item.query)
          else if (event.type === 'turn.failed') throw new Error(event.error.message)
          else if (event.type === 'error') throw new Error(event.message)
        }
        if (!final) throw appError('noAnswer')
        return final
      }
    }
  }
}

const DEMO_URL = 'https://demo.invalid'

/** DEMO data for development and tests. Clearly marked; never a real vacancy. */
export function demoResult(now: string): SearchResult {
  const ev = (path: string, quote: string) => ({ url: `${DEMO_URL}${path}`, quote, checkedAt: now })
  const job = (n: number, company: string, title: string, stack: string[]): JobFinding => ({
    company: `${company} (DEMO)`,
    companyWebsite: null,
    companyAlreadyKnown: false,
    title,
    url: `${DEMO_URL}/jobs/${n}`,
    atsProvider: 'other',
    atsJobId: `demo-${n}`,
    locations: [{ text: 'Berlin, Germany', country: 'Germany', mode: 'hybrid' }],
    liveness: { status: 'unconfirmed', reason: 'Demo data from the test adapter', evidence: [] },
    countryFits: [
      {
        country: 'Germany',
        status: 'eligible',
        reasons: ['Hybrid in Berlin (demo)'],
        evidence: [ev(`/jobs/${n}`, 'Berlin, hybrid')]
      },
      { country: 'Armenia', status: 'unclear', reasons: ['Remote EMEA does not confirm Armenia (demo)'], evidence: [] }
    ],
    workAuthorization: { status: 'not_disclosed', evidence: [] },
    salaries: [],
    techStack: stack,
    frontendShare: { level: 'dominant', frameworks: stack.filter((s) => /react|angular/i.test(s)), evidence: [] },
    productFit: { domain: 'demo', userScenario: null, evidence: [] },
    experienceMatch: { matches: [], gaps: ['Demo data: match was not checked'] },
    ukraineTies: { result: 'unverified', summary: 'Demo data', evidence: [] },
    suggestedBucket: 'liveness_unconfirmed',
    summary: 'Test record for checking the UI and the database. Not a real job.'
  })
  return {
    searchedAt: now,
    queries: ['demo: senior frontend react germany'],
    jobs: [
      job(1, 'Observa', 'Senior Frontend Engineer', ['React', 'TypeScript', 'D3', 'GraphQL']),
      job(2, 'Flagly', 'Product Engineer (Frontend)', ['React', 'Next.js', 'Node.js', 'PostgreSQL'])
    ],
    rejected: [
      {
        company: 'Langfuse',
        title: 'Frontend Engineer',
        url: null,
        summary: 'Demo: LLM observability UI',
        locations: ['Berlin, Germany'],
        techStack: ['React', 'TypeScript'],
        reason: 'company_on_list',
        details: 'Demo: company is on the rejected list'
      },
      {
        company: 'Tracewise (DEMO)',
        title: 'Senior Frontend Engineer',
        url: `${DEMO_URL}/jobs/dropped-1`,
        summary: 'Demo: tracing UI for distributed systems',
        locations: ['London, UK'],
        techStack: ['React', 'TypeScript', 'WebGL'],
        reason: 'location',
        details: 'Demo: office in London only, no Germany or Armenia option'
      },
      {
        company: 'Datanest (DEMO)',
        title: 'Fullstack Engineer',
        url: `${DEMO_URL}/jobs/dropped-2`,
        summary: 'Demo: data catalog for analytics teams',
        locations: ['Munich, Germany'],
        techStack: ['Go', 'React', 'PostgreSQL'],
        reason: 'role_type',
        details: 'Demo: about 80% backend in Go'
      }
    ],
    notes: 'DEMO: test adapter result, Codex was not called.'
  }
}

/** Test adapter: no network, no plan usage. `respond` decides each answer (attempt 0 = main ask, 1 = repair). */
export class FakeResearchAdapter implements ResearchAdapter {
  readonly name = 'fake'
  readonly prompts: string[] = []
  /** Options of every started session, so tests can check web access. */
  readonly sessions: SessionOptions[] = []

  constructor(
    private readonly respond: (attempt: number, prompt: string) => string | Promise<string> = () =>
      JSON.stringify(demoResult(new Date().toISOString())),
    private readonly delayMs = 0
  ) {}

  startSession(options: SessionOptions): ResearchSession {
    this.sessions.push(options)
    let attempt = 0
    return {
      ask: async (prompt, _schema, signal, onProgress) => {
        this.prompts.push(prompt)
        onProgress('fake')
        if (this.delayMs) {
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, this.delayMs)
            signal.addEventListener('abort', () => {
              clearTimeout(t)
              reject(new Error('aborted'))
            })
          })
        }
        if (signal.aborted) throw new Error('aborted')
        return this.respond(attempt++, prompt)
      }
    }
  }
}
