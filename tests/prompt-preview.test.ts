import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDb } from '../src/main/db'
import { Scheduler } from '../src/main/scheduler'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { SearchService } from '../src/main/search/service'
import { makeResult } from './fixtures'

let dir: string
let db: AppDb
let clock: Date
let adapter: FakeResearchAdapter
let search: SearchService

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-preview-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', 'Senior Frontend Engineer with React, Angular')
  clock = new Date(2026, 11, 1, 10, 0)
  adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult()))
  search = new SearchService({ db, adapter, model: () => 'gpt-6.2-sol', canUse: async () => true, now: () => clock })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('prompt preview before a manual search', () => {
  it('sends exactly the prompt that was shown, and keeps it with the run', async () => {
    const preview = await search.preview()
    expect(preview.prompt).toContain('Senior Frontend Engineer with React, Angular')
    expect(preview.model).toBe('gpt-6.2-sol')
    expect(preview.schemaChars).toBeGreaterThan(1000)
    expect(adapter.prompts).toHaveLength(0) // nothing sent yet

    clock = new Date(2026, 11, 1, 10, 5) // the prompt is not rebuilt with a new time
    const run = await search.run(() => {}, 'manual', preview.id)
    expect(adapter.prompts[0]).toBe(preview.prompt)
    expect(db.getRun(run.id)?.prompt).toBe(preview.prompt)
  })

  it('a preview can be confirmed only once, and only the latest one', async () => {
    const first = await search.preview()
    const second = await search.preview()
    await expect(search.run(() => {}, 'manual', first.id)).rejects.toThrow(/E:promptExpired/)
    await search.run(() => {}, 'manual', second.id)
    await expect(search.run(() => {}, 'manual', second.id)).rejects.toThrow(/E:promptExpired/)
    await expect(search.run(() => {}, 'manual', 'made-up')).rejects.toThrow(/E:promptExpired/)
  })

  it('keeps the confirmed snapshot when saved preferences change meanwhile; the next preview sees them (Stage 5)', async () => {
    const confirmed = await search.preview()
    db.addCustomPreference('company', 'Developer tools', 'more')
    const run = await search.run(() => {}, 'manual', confirmed.id)
    expect(run.prompt).not.toContain('Developer tools')
    const fresh = await search.preview()
    expect(fresh.prompt).toContain('Developer tools')
  })

  it('is out of date after another run or after 30 minutes', async () => {
    const stale = await search.preview()
    await search.run(() => {}) // e.g. a scheduled run in between: seen jobs changed
    await expect(search.run(() => {}, 'manual', stale.id)).rejects.toThrow(/E:promptExpired/)

    const old = await search.preview()
    clock = new Date(2026, 11, 1, 10, 31)
    await expect(search.run(() => {}, 'manual', old.id)).rejects.toThrow(/E:promptExpired/)
  })

  it('uses the edited resume text', async () => {
    db.saveResumeText('My own rewritten resume: React, Angular, dashboards')
    const preview = await search.preview()
    expect(preview.prompt).toContain('My own rewritten resume: React, Angular, dashboards')
    expect(preview.prompt).toContain('File: cv.txt (text edited by the candidate)')
    expect(preview.prompt).not.toContain('Senior Frontend Engineer with React, Angular')
  })

  it('is not built when the search cannot start', async () => {
    db.clearResume()
    db.savePreferences({ countries: ['Germany'], minSalary: null, currency: 'EUR', wishes: 'frontend' })
    await expect(search.preview()).rejects.toThrow(/E:needResume$/)
    // The resume typed in the app (no file) is enough; leaving it out of one run then needs wishes.
    db.saveResumeText('Typed resume: React')
    const d = structuredClone(search.launchState().saved)
    d.resume!.include = false
    d.wishes = ''
    await expect(search.preview(d)).rejects.toThrow(/E:needResumeOrWishes/)
    d.wishes = 'frontend'
    await expect(search.preview(d)).resolves.toMatchObject({ params: { resume: { include: false } } })
  })

  it('scheduled searches run without confirmation and keep their prompt too', async () => {
    clock = new Date(2026, 10, 29, 12)
    const scheduler = new Scheduler({ db, search, onProgress: () => {}, onChanged: () => {}, now: () => clock })
    scheduler.create({
      kind: 'weekly',
      dates: [],
      weekdays: [1],
      time: '09:00',
      anchorDate: null,
      enabled: true,
      runIfRecent: false
    })
    clock = new Date(2026, 10, 30, 9, 1)
    await scheduler.tick()
    const run = db.lastRun()
    expect(run?.trigger).toBe('schedule')
    expect(run?.prompt).toBe(adapter.prompts[0])
  })
})
