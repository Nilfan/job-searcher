import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { JobImportService } from '../src/main/job-import/service'
import { NotificationCenter, reported } from '../src/main/notifications'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { errorMessage } from '../src/shared/errors'
import type { AppNotification } from '../src/shared/notifications'
import type { JobImportResult } from '../src/shared/search/job-import'
import { makeJob } from './fixtures'

const added = (issues: Extract<JobImportResult, { jobId: number }>['issues'] = []): JobImportResult => ({
  status: 'added',
  jobId: 1,
  title: 'T',
  company: 'C',
  tab: 'found',
  issues,
  notes: '',
  via: null
})

describe('the notification center', () => {
  it('keeps only warnings and errors of finished tasks, oldest first, one entry per task', () => {
    const changes: AppNotification[][] = []
    let t = 0
    const center = new NotificationCenter(
      (list) => changes.push(list),
      () => new Date(Date.UTC(2026, 11, 6, 10, 0, t++))
    )
    center.jobImport('https://a.example/1', added()) // clean success: nothing
    center.error('salary', errorMessage('cancelled')) // a Stop: nothing
    center.failedItems('company_info', []) // nothing failed: nothing
    expect(center.all()).toEqual([])

    center.jobImport('https://a.example/2', { status: 'unavailable', reason: 'JS only', notes: '', source: null })
    center.error('search', errorMessage('usageLimit', 'limit'))
    center.jobImport('https://a.example/3', added([{ kind: 'closed', detail: 'No longer accepting' }]))
    center.failedItems('salary', [{ name: 'Job — Co', message: 'E:timeout' }])
    center.jobImport('https://a.example/4', added()) // a later success does not clear earlier entries

    const list = center.all()
    expect(list.map((n) => [n.id, n.level, n.kind, n.url])).toEqual([
      [1, 'warning', 'job_import', 'https://a.example/2'],
      [2, 'error', 'search', null],
      [3, 'warning', 'job_import', 'https://a.example/3'],
      [4, 'warning', 'salary', null]
    ])
    expect(list.map((n) => n.finishedAt)).toEqual([...list.map((n) => n.finishedAt)].sort())
    expect(list[1].error).toBe('E:usageLimit|limit')
    expect(changes).toHaveLength(4)
  })

  it('dismisses one entry only; the others keep their order; an unknown id changes nothing', () => {
    const changes: AppNotification[][] = []
    const center = new NotificationCenter((list) => changes.push(list))
    for (const kind of ['search', 'salary', 'preferences'] as const) center.error(kind, errorMessage('timeout'))
    expect(center.dismiss(2).map((n) => n.id)).toEqual([1, 3])
    expect(changes).toHaveLength(4)
    expect(center.dismiss(2).map((n) => n.id)).toEqual([1, 3])
    expect(changes).toHaveLength(4) // nothing changed, no event
    center.error('chat', errorMessage('timeout'))
    expect(center.all().map((n) => n.id)).toEqual([1, 3, 4]) // ids never reused
    center.dismiss(1)
    center.dismiss(3)
    center.dismiss(4)
    expect(center.all()).toEqual([])
  })

  it('reports a failure of a task that started, but not a refusal before it started', async () => {
    const gate = new AiGate()
    const center = new NotificationCenter()
    // Refused before it started (the gate never held it): shown where the user clicked, not here.
    await expect(
      reported(center, gate, 'salary', async () => {
        throw new Error(errorMessage('needResume'))
      })
    ).rejects.toThrow()
    expect(center.all()).toEqual([])
    // Started (claimed the gate synchronously) and failed.
    await expect(
      reported(
        center,
        gate,
        'salary',
        async () => {
          const release = gate.claim('salary')
          try {
            await Promise.resolve()
            throw new Error(errorMessage('timeout'))
          } finally {
            release()
          }
        },
        'https://x.example'
      )
    ).rejects.toThrow()
    expect(center.all()).toMatchObject([
      { level: 'error', kind: 'salary', error: 'E:timeout', url: 'https://x.example' }
    ])
  })
})

describe('starting an import by URL in the background', () => {
  let dir: string
  let db: AppDb
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'js-notice-'))
    db = new AppDb(join(dir, 'app.db'))
    db.setResume('cv.txt', 'React')
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const CHOICE = { provider: 'openai' as const, model: null, effort: null }
  const answer = JSON.stringify({ outcome: 'job', reason: '', pagesRead: [], finding: makeJob(), notes: '' })

  it('resolves once accepted, before the model answers; the result arrives once, at the end', async () => {
    const finished: unknown[] = []
    const states: unknown[] = []
    let release!: (s: string) => void
    const answerLater = new Promise<string>((r) => (release = r))
    const gate = new AiGate()
    const s = new JobImportService({
      db,
      gate,
      adapter: new FakeResearchAdapter(() => answerLater),
      canUse: async () => true,
      onState: (r) => states.push(r?.url ?? null),
      onFinished: (url, outcome) => finished.push({ url, outcome })
    })
    const accepted = await s.start('https://jobs.example.com/1', CHOICE)
    expect(accepted).toEqual({ url: 'https://jobs.example.com/1' })
    expect(s.current?.url).toBe('https://jobs.example.com/1')
    expect(gate.current?.kind).toBe('job_import')
    expect(finished).toEqual([])
    // A second start while it runs is refused.
    await expect(s.start('https://jobs.example.com/2', CHOICE)).rejects.toThrow(/E:aiBusy/)

    release(answer)
    await new Promise((r) => setTimeout(r, 20))
    expect(finished).toHaveLength(1)
    expect(finished[0]).toMatchObject({ url: 'https://jobs.example.com/1', outcome: { result: { status: 'added' } } })
    expect(states).toEqual(['https://jobs.example.com/1', null])
    expect(gate.busy).toBe(false)
  })

  it('pre-start problems are thrown by start itself and start nothing', async () => {
    const adapter = new FakeResearchAdapter(() => answer)
    const finished: unknown[] = []
    const notReady = new JobImportService({
      db,
      adapter: { name: 'codex', startSession: (o) => adapter.startSession(o) },
      canUse: async () => false,
      onFinished: (url, o) => finished.push(o)
    })
    await expect(notReady.start('https://jobs.example.com/1', CHOICE)).rejects.toThrow(/E:signInFirst/)
    await expect(notReady.start('not a link', CHOICE)).rejects.toThrow(/E:badJobUrl/)
    const gate = new AiGate()
    gate.claim('salary')
    const busy = new JobImportService({ db, gate, adapter, canUse: async () => true })
    await expect(busy.start('https://jobs.example.com/1', CHOICE)).rejects.toThrow(/E:aiBusy/)
    expect(adapter.sessions).toEqual([])
    expect(finished).toEqual([])
  })

  it('a Stop after acceptance ends with a cancel error, which the center does not list', async () => {
    const center = new NotificationCenter()
    const s = new JobImportService({
      db,
      adapter: new FakeResearchAdapter(() => answer, 200),
      canUse: async () => true,
      onFinished: (url, o) =>
        'result' in o ? center.jobImport(url, o.result) : center.error('job_import', o.error, url)
    })
    await s.start('https://jobs.example.com/1', CHOICE)
    s.cancel()
    await new Promise((r) => setTimeout(r, 20))
    expect(center.all()).toEqual([])
    expect(db.listJobs()).toEqual([])
  })
})
