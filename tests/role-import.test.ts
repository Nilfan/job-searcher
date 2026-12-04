import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiGate } from '../src/main/ai-gate'
import { AppDb } from '../src/main/db'
import { demoRoleImportAnswer } from '../src/main/resume-roles/demo'
import { buildRoleImportPrompt } from '../src/main/resume-roles/prompt'
import { RoleImportService } from '../src/main/resume-roles/service'
import { parseRoleImport } from '../src/main/resume-roles/validate'
import { FakeResearchAdapter } from '../src/main/search/adapters'
import { addRuleItems } from '../src/renderer/src/features/import-role-rules/model/merge'
import { criteriaToDraft } from '../src/renderer/src/entities/profile/model/draft'
import { EMPTY_CRITERIA } from '../src/shared/search/request'

const RESUME = [
  'Senior Frontend Engineer at Acme: React, TypeScript, interactive SVG charts.',
  'Set up Nx monorepos for four product teams.',
  'Earlier: Frontend Developer, Vue and a little GraphQL.'
].join('\n')

let dir: string
let db: AppDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'js-role-import-'))
  db = new AppDb(join(dir, 'app.db'))
  db.setResume('cv.txt', RESUME)
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const answer = (roles: { name: string; quote: string }[], stack: { name: string; quote: string; core: boolean }[]) =>
  JSON.stringify({ roles, stack })

describe('plan 9.3: roles and stack from the resume', () => {
  it('reads the saved original resume (never the summary), offline, and saves nothing', async () => {
    db.setResumeSummary({ text: 'SUMMARY TEXT', source: RESUME, model: null, effort: null })
    const before = db.getProfile()
    const gate = new AiGate()
    const adapter = new FakeResearchAdapter(() =>
      answer(
        [{ name: 'Senior Frontend Engineer', quote: 'Senior Frontend Engineer' }],
        [
          { name: 'React', quote: 'React', core: true },
          { name: 'Nx', quote: 'Set up Nx monorepos', core: true }
        ]
      )
    )
    const result = await new RoleImportService({ db, adapter, canUse: async () => true, gate }).extract()
    expect(adapter.sessions).toEqual([{ web: 'off' }])
    expect(adapter.prompts[0]).toContain(RESUME)
    expect(adapter.prompts[0]).not.toContain('SUMMARY TEXT')
    expect(result.roles.map((r) => r.name)).toEqual(['Senior Frontend Engineer'])
    expect(result.stack.map((x) => [x.name, x.core])).toEqual([
      ['React', true],
      ['Nx', true]
    ])
    expect(db.getProfile()).toEqual(before)
    expect(gate.busy).toBe(false)
  })

  it('drops items whose quote is not in the resume and merges repeats', () => {
    const outcome = parseRoleImport(
      answer(
        [
          { name: 'Frontend Developer', quote: 'Frontend Developer' },
          { name: 'frontend developer ', quote: 'Frontend Developer' },
          { name: 'Engineering Manager', quote: 'managed a team of ten' }
        ],
        [
          { name: 'GraphQL', quote: 'a little GraphQL', core: false },
          { name: 'Kubernetes', quote: 'Kubernetes clusters', core: true }
        ]
      ),
      RESUME
    )
    expect(outcome).toMatchObject({
      ok: true,
      roles: [{ name: 'Frontend Developer' }],
      stack: [{ name: 'GraphQL', core: false }],
      dropped: 2
    })
  })

  it('an invalid answer is repaired once, then refused; no resume means no call', async () => {
    const adapter = new FakeResearchAdapter(() => 'not json')
    const svc = new RoleImportService({ db, adapter, canUse: async () => true })
    await expect(svc.extract()).rejects.toThrow(/schemaFailedTwice/)
    expect(adapter.prompts).toHaveLength(2)
    db.clearResume()
    await expect(svc.extract()).rejects.toThrow(/summaryNeedsResume/)
    expect(adapter.prompts).toHaveLength(2)
  })

  it('cancel stops the request', async () => {
    const svc = new RoleImportService({
      db,
      adapter: new FakeResearchAdapter(() => answer([], []), 200),
      canUse: async () => true
    })
    const running = svc.extract()
    svc.cancel()
    await expect(running).rejects.toThrow(/cancelled/)
  })

  it('the prompt asks for held roles and used technologies with verbatim quotes; the demo answer passes the check', () => {
    const prompt = buildRoleImportPrompt(RESUME)
    expect(prompt).toMatch(/no web access/)
    expect(prompt).toMatch(/Do not invent roles/)
    expect(prompt).toMatch(/VERBATIM/)
    const demo = parseRoleImport(demoRoleImportAnswer(prompt), RESUME)
    expect(demo).toMatchObject({ ok: true, dropped: 0 })
  })
})

describe('plan 9.3: confirmed items go into the draft of the role rules', () => {
  it('keeps the existing values, skips duplicates and touches no other rule', () => {
    const draft = criteriaToDraft({
      hard: {
        ...EMPTY_CRITERIA.hard,
        targetRoles: ['Senior Frontend Engineer'],
        requiredFrameworksAnyOf: ['React'],
        excludedDomains: ['Gambling']
      }
    })
    const { criteria, added } = addRuleItems(
      draft,
      ['senior frontend engineer', 'Frontend Developer', '  '],
      ['react', 'Vue', 'Vue', 'Nx']
    )
    expect(criteria.hard.targetRoles).toBe('Senior Frontend Engineer\nFrontend Developer')
    expect(criteria.hard.requiredFrameworksAnyOf).toBe('React\nVue\nNx')
    expect(criteria.hard.excludedDomains).toBe('Gambling')
    expect(added).toEqual({ roles: 1, stack: 2 })
  })

  it('fills empty lists and changes nothing when every item is already there', () => {
    const empty = criteriaToDraft(EMPTY_CRITERIA)
    const first = addRuleItems(empty, ['Frontend Developer'], ['Vue'])
    expect(first.criteria.hard.targetRoles).toBe('Frontend Developer')
    const again = addRuleItems(first.criteria, ['Frontend Developer'], ['vue'])
    expect(again.added).toEqual({ roles: 0, stack: 0 })
    expect(again.criteria).toEqual(first.criteria)
  })
})
