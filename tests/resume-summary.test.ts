import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb, resumeVersion } from '../src/main/db'
import { demoResumeSummaryAnswer } from '../src/main/resume-summary/demo'
import { buildResumeSummaryPrompt } from '../src/main/resume-summary/prompt'
import { ResumeSummaryService } from '../src/main/resume-summary/service'
import { formatIssues, parseResumeSummary, unmatchedNumbers } from '../src/main/resume-summary/validate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { buildDirectionPrompt } from '../src/main/search/directions'
import { normalizeLaunchParams, saveLaunchBlock } from '../src/main/search/launch'
import { SearchService } from '../src/main/search/service'
import { launchChanges, sentResumeText, type LaunchParams } from '../src/shared/search/launch'
import { makeResult } from './fixtures'

const FULL =
  'Jane Doe, jane@example.com, +49 111 222. Senior Frontend Engineer at Acme (2019–2024): React, TypeScript, charts; cut load time by 40%. Hobbies: chess.'
const SUMMARY = 'Senior Frontend Engineer, Acme 2019–2024. React, TypeScript, charts. Cut load time by 40%.'
const NOW = '2026-12-04T10:00:00.000Z'

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-resume-summary-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', FULL)
  db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: '' })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const answer = (summary: string, omitted: string[] = ['contact details']) => JSON.stringify({ summary, omitted })

function summarizer(respond: (attempt: number, prompt: string) => string, gate?: AiGate, delayMs = 0) {
  const adapter = new FakeResearchAdapter(respond, delayMs)
  return {
    adapter,
    svc: new ResumeSummaryService({ db, adapter, canUse: async () => true, gate, now: () => new Date(NOW) })
  }
}

describe('plan 9.1: stored summary', () => {
  it('is kept apart from the resume, linked to its version, and goes outdated when the resume changes', () => {
    expect(db.getProfile().resumeSummary).toBeNull()
    db.setResumeSummary({ text: SUMMARY, source: FULL, model: 'm', effort: 'high' }, new Date(NOW))
    expect(db.getProfile().resume?.text).toBe(FULL)
    expect(db.getProfile().resumeSummary).toEqual({
      text: SUMMARY,
      createdAt: NOW,
      editedAt: null,
      model: 'm',
      effort: 'high',
      stale: false
    })
    db.saveResumeText(`${FULL} Also Vue.`)
    expect(db.getProfile().resumeSummary).toMatchObject({ text: SUMMARY, stale: true })
    // Kept as it is after the user checked it.
    db.markSummaryCurrent()
    expect(db.getProfile().resumeSummary).toMatchObject({ text: SUMMARY, stale: false })
    // A new upload makes it outdated again; the text is never rewritten on its own.
    db.setResume('cv2.txt', 'Other resume')
    expect(db.getProfile().resumeSummary).toMatchObject({ text: SUMMARY, stale: true })
  })

  it('a user edit keeps the link to the version it was made from; an empty text removes it', () => {
    db.setResumeSummary({ text: SUMMARY, source: FULL, model: null, effort: null })
    db.saveProfile({ resumeSummary: `${SUMMARY}\nGerman B1.` }, new Date(NOW))
    expect(db.getProfile().resumeSummary).toMatchObject({ editedAt: NOW, stale: false })
    // Resume and summary saved together: the summary still belongs to the old resume.
    db.saveProfile({ resumeText: `${FULL} Vue.`, resumeSummary: `${SUMMARY}\nVue.` })
    expect(db.getProfile().resumeSummary).toMatchObject({ text: `${SUMMARY}\nVue.`, stale: true })
    db.saveProfile({ resumeSummary: '  ' })
    expect(db.getProfile().resumeSummary).toBeNull()
  })

  it('a summary written by hand is linked to the resume saved with it', () => {
    db.saveProfile({ resumeSummary: SUMMARY })
    expect(db.getProfile().resumeSummary).toMatchObject({ createdAt: null, stale: false })
  })

  it('is refused when too long, and goes with the resume when the resume is cleared', () => {
    expect(() => db.saveProfile({ resumeSummary: 'x'.repeat(12_001) })).toThrow(/summaryTooLong/)
    db.setResumeSummary({ text: SUMMARY, source: FULL, model: null, effort: null })
    expect(db.dataSummary().resume.summary).toBe(true)
    db.clearResume()
    expect(db.getProfile().resumeSummary).toBeNull()
    expect(() => db.saveProfile({ resumeSummary: SUMMARY })).toThrow(/summaryNeedsResume/)
  })

  it('the version ignores line endings and outer spaces only', () => {
    expect(resumeVersion(' a\r\nb ')).toBe(resumeVersion('a\nb'))
    expect(resumeVersion('a b')).not.toBe(resumeVersion('a  b'))
  })
})

describe('plan 9.1: generating the summary', () => {
  it('runs offline with the chosen model, sends only the resume and saves the result', async () => {
    db.savePreferences({ countries: ['DE'], minSalary: null, currency: 'EUR', wishes: 'SECRET WISH' })
    const gate = new AiGate()
    const { adapter, svc } = summarizer(() => answer(SUMMARY), gate)
    const result = await svc.summarize({ model: 'strong', effort: 'xhigh' })
    expect(adapter.sessions).toEqual([{ web: 'off', model: 'strong', effort: 'xhigh' }])
    expect(adapter.prompts[0]).toContain(FULL)
    expect(adapter.prompts[0]).not.toContain('SECRET WISH')
    expect(result.omitted).toEqual(['contact details'])
    expect(result.unmatchedNumbers).toEqual([])
    expect(result.profile.resumeSummary).toMatchObject({ text: SUMMARY, model: 'strong', effort: 'xhigh' })
    expect(gate.busy).toBe(false)
  })

  it('without a saved resume the model is not asked', async () => {
    db.clearResume()
    const { adapter, svc } = summarizer(() => answer(SUMMARY))
    await expect(svc.summarize({ model: null, effort: null })).rejects.toThrow(/summaryNeedsResume/)
    expect(adapter.prompts).toHaveLength(0)
  })

  it('a failed answer, a repair failure, a cancel and a timeout keep the earlier summary', async () => {
    db.setResumeSummary({ text: 'Earlier', source: FULL, model: null, effort: null })
    db.saveProfile({ resumeSummary: 'Earlier, edited' })

    const bad = summarizer(() => 'not json')
    await expect(bad.svc.summarize({ model: null, effort: null })).rejects.toThrow(/schemaFailedTwice/)
    expect(bad.adapter.prompts).toHaveLength(2) // one repair
    expect(db.getProfile().resumeSummary?.text).toBe('Earlier, edited')

    const slow = summarizer(() => answer(SUMMARY), undefined, 200)
    const running = slow.svc.summarize({ model: null, effort: null })
    slow.svc.cancel()
    await expect(running).rejects.toThrow(/cancelled/)
    expect(db.getProfile().resumeSummary?.text).toBe('Earlier, edited')

    const late = new ResumeSummaryService({
      db,
      adapter: new FakeResearchAdapter(() => answer(SUMMARY), 200),
      canUse: async () => true,
      timeoutMs: 20
    })
    await expect(late.summarize({ model: null, effort: null })).rejects.toThrow(/timeout/)
    expect(db.getProfile().resumeSummary?.text).toBe('Earlier, edited')
  })

  it('repairs an answer as long as the resume, and accepts the shorter one', async () => {
    const long = `${'React TypeScript charts. '.repeat(120)}`
    db.saveResumeText(long)
    const { adapter, svc } = summarizer((attempt) => answer(attempt === 0 ? long : 'React, TypeScript, charts.'))
    await svc.summarize({ model: null, effort: null })
    expect(adapter.prompts[1]).toMatch(/about as long as the resume/)
    expect(db.getProfile().resumeSummary?.text).toBe('React, TypeScript, charts.')
  })

  it('a resume changed while the model worked leaves the new summary outdated', async () => {
    const { svc } = summarizer(() => {
      db.saveResumeText(`${FULL} Changed meanwhile.`)
      return answer(SUMMARY)
    })
    const result = await svc.summarize({ model: null, effort: null })
    expect(result.profile.resumeSummary).toMatchObject({ text: SUMMARY, stale: true })
  })

  it('reports numbers the resume does not contain, without refusing the summary', () => {
    expect(unmatchedNumbers('Acme 2019–2024, 7 years, 40%', FULL)).toEqual(['7'])
    const outcome = parseResumeSummary(answer('Acme, 12 engineers'), FULL)
    expect(outcome).toMatchObject({ ok: true, unmatchedNumbers: ['12'] })
  })

  it('plan 9.3: the prompt asks for grouped facts without dates, intro, narrative or invented experience', () => {
    const prompt = buildResumeSummaryPrompt(FULL)
    expect(prompt).toMatch(/no web access/)
    expect(prompt).toMatch(/Never add a skill/)
    expect(prompt).toMatch(/Roles and specialization[\s\S]*Industries and product areas[\s\S]*Technologies/)
    expect(prompt).toMatch(/Practical work and engineering skills/)
    expect(prompt).toMatch(/No introduction, no "Summary"/)
    expect(prompt).toMatch(/Each essential fact appears ONCE/)
    expect(prompt).toMatch(/Employment dates, durations and the chronology/)
    expect(prompt).toMatch(/Employer and project names by default/)
    expect(prompt).toMatch(/You may rephrase and merge/)
    expect(prompt).not.toMatch(/Keep facts exactly/)
    expect(prompt).toMatch(/contact details/i)
    expect(prompt).toMatch(/Career objectives and wishes/)
    const demo = JSON.parse(demoResumeSummaryAnswer(prompt)).summary as string
    expect(demo).toMatch(/^DEMO/)
    expect(formatIssues(demo)).toEqual([])
  })

  it('plan 9.3: years and an intro section are format issues', () => {
    expect(formatIssues('Roles\n- Frontend engineer, 2019–2024')[0]).toMatch(/years \(2019, 2024\)/)
    expect(formatIssues('Summary: passionate engineer\n- React')[0]).toMatch(/introductory/)
    expect(formatIssues('## Профиль\n- React')[0]).toMatch(/introductory/)
    expect(formatIssues('Technologies\n- ES2015, React 18, Node.js 20')).toEqual([])
  })

  it('plan 9.3: dates left in are sent back once; a failed fix keeps the first answer and reports the issue', async () => {
    const grouped = 'Roles and specialization\n- Senior frontend engineer\nTechnologies\n- React, TypeScript'
    const fixedOnce = summarizer((attempt) => answer(attempt === 0 ? `${grouped}\n- Acme 2019–2024` : grouped))
    const fixed = await fixedOnce.svc.summarize({ model: null, effort: null })
    expect(fixedOnce.adapter.prompts[1]).toMatch(/leave out employment dates/)
    expect(fixed.formatIssues).toEqual([])
    expect(db.getProfile().resumeSummary?.text).toBe(grouped)

    const stubborn = summarizer((attempt) => (attempt === 0 ? answer(`${grouped}\n- 2019`) : 'not json'))
    const kept = await stubborn.svc.summarize({ model: null, effort: null })
    expect(kept.formatIssues[0]).toMatch(/years/)
    expect(db.getProfile().resumeSummary?.text).toBe(`${grouped}\n- 2019`)
  })
})

function search() {
  const adapter = new FakeResearchAdapter(() => JSON.stringify(makeResult([])))
  return {
    adapter,
    s: new SearchService({ db, adapter, model: () => null, canUse: async () => true, language: () => 'en' })
  }
}

describe('plan 9.1: choosing the summary for a run', () => {
  beforeEach(() => db.setResumeSummary({ text: SUMMARY, source: FULL, model: null, effort: null }))

  it('every dialog starts with the full resume; the saved summary is offered', () => {
    const { s } = search()
    expect(s.launchState().initial.resume).toMatchObject({
      variant: 'full',
      text: FULL,
      summary: { text: SUMMARY, stale: false }
    })
  })

  it('only the chosen text reaches the prompt, the brief and the run record', async () => {
    const { s, adapter } = search()
    const { saved, fingerprint } = s.launchState()
    const d: LaunchParams = structuredClone(saved)
    d.resume!.variant = 'summary'
    d.resume!.summary!.text = `${SUMMARY} Edited for this run.`
    const preview = await s.preview(d, fingerprint)
    expect(preview.params.resume).toMatchObject({ variant: 'summary', text: FULL })
    expect(sentResumeText(preview.params.resume!)).toBe(`${SUMMARY} Edited for this run.`)
    expect(preview.prompt).toContain(`${SUMMARY} Edited for this run.`)
    expect(preview.prompt).toContain('A compact summary of the full resume')
    expect(preview.prompt).not.toContain('jane@example.com')
    expect(launchChanges(saved, preview.params).map((c) => c.kind)).toEqual(['resumeVariant', 'summaryEdited'])
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(adapter.prompts[0]).toBe(preview.prompt)
    expect(run.launch).toMatchObject({
      resumeVariant: 'summary',
      resumeChars: `${SUMMARY} Edited for this run.`.length
    })
    // The saved summary is unchanged by a run-only edit.
    expect(db.getProfile().resumeSummary?.text).toBe(SUMMARY)
  })

  it('the full text is sent by default and recorded as such', async () => {
    const { s } = search()
    const preview = await s.preview()
    expect(preview.prompt).toContain('jane@example.com')
    expect(preview.prompt).not.toContain('A compact summary of the full resume')
    const run = await s.run(() => {}, 'manual', preview.id)
    expect(run.launch).toMatchObject({ resumeVariant: 'full', resumeChars: FULL.length })
  })

  it('an empty chosen summary is refused; the full text is never put in its place', async () => {
    const { s } = search()
    const d = structuredClone(s.launchState().saved)
    d.resume!.variant = 'summary'
    d.resume!.summary!.text = '   '
    await expect(s.preview(d)).rejects.toThrow(/summaryEmpty/)
  })

  it('the summary does not lift the requirement of a filled-in full resume', async () => {
    const { s } = search()
    const d = structuredClone(s.launchState().saved)
    d.resume!.variant = 'summary'
    d.resume!.text = ''
    await expect(s.preview(d)).rejects.toThrow(/resumeEmpty/)
  })

  it('without a saved summary it cannot be chosen', () => {
    db.saveProfile({ resumeSummary: '' })
    const { s } = search()
    const d = structuredClone(s.launchState().saved)
    expect(d.resume!.summary).toBeNull()
    d.resume!.variant = 'summary'
    d.resume!.summary = { text: 'Sneaked in', stale: false }
    expect(() => normalizeLaunchParams(d, s.launchState().saved)).toThrow(/summaryEmpty/)
  })

  it('an outdated summary is marked in the dialog', () => {
    db.saveResumeText(`${FULL} New job.`)
    expect(search().s.launchState().saved.resume!.summary).toMatchObject({ stale: true })
  })

  it('"Save to my settings" saves an edited summary, never the choice of the variant', () => {
    const { s } = search()
    const d = structuredClone(s.launchState().saved)
    d.resume!.variant = 'summary'
    d.resume!.summary!.text = `${SUMMARY} Saved.`
    const params = normalizeLaunchParams(d, s.launchState().saved, false)
    expect(saveLaunchBlock(db, 'resume', params).saved).toBe(1)
    expect(db.getProfile().resumeSummary).toMatchObject({ text: `${SUMMARY} Saved.`, stale: false })
    expect(s.launchState().saved.resume!.variant).toBe('full')
  })

  it('"Choose directions" uses the chosen text too', () => {
    const { s } = search()
    const d = structuredClone(s.launchState().saved)
    d.resume!.variant = 'summary'
    const prompt = buildDirectionPrompt(normalizeLaunchParams(d, s.launchState().saved, false))
    expect(prompt).toContain(SUMMARY)
    expect(prompt).not.toContain('jane@example.com')
  })
})
