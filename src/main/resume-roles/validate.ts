import { z } from 'zod'
import {
  MAX_IMPORT_NAME_LENGTH,
  MAX_IMPORT_QUOTE_LENGTH,
  MAX_IMPORT_ROLES,
  MAX_IMPORT_STACK,
  ruleItemKey,
  type RoleImport
} from '../../shared/search/resume-roles'

const item = {
  name: z.string().min(1).max(MAX_IMPORT_NAME_LENGTH),
  quote: z.string().min(1).max(MAX_IMPORT_QUOTE_LENGTH)
}

/** Plan 9.3: the strict answer schema of "Import roles and stack". */
export const RoleImportAnswer = z
  .object({
    roles: z.array(z.object(item).strict()).max(MAX_IMPORT_ROLES),
    stack: z.array(z.object({ ...item, core: z.boolean() }).strict()).max(MAX_IMPORT_STACK)
  })
  .strict()

export function roleImportJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(RoleImportAnswer, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}

/** Text for the quote check: case, punctuation and spacing ignored. */
const loose = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export type RoleImportOutcome = ({ ok: true } & RoleImport) | { ok: false; errors: string[] }

/**
 * Parses an answer: JSON and the strict schema (a failure asks for one repair). Items whose quote is not in the
 * resume are dropped and counted, so a rule never rests on something the resume does not say; repeats are merged.
 */
export function parseRoleImport(raw: string, resume: string): RoleImportOutcome {
  let value: unknown
  try {
    value = JSON.parse(
      raw
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
    )
  } catch {
    return { ok: false, errors: ['The answer is not valid JSON.'] }
  }
  const parsed = RoleImportAnswer.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`)
    }
  const source = loose(resume)
  let dropped = 0
  const keep = <T extends { name: string; quote: string }>(items: T[]): T[] => {
    const seen = new Set<string>()
    const out: T[] = []
    for (const x of items) {
      const name = x.name.trim().replace(/\s+/g, ' ')
      const key = ruleItemKey(name)
      const quote = loose(x.quote)
      if (!key || !quote || !source.includes(quote)) {
        dropped++
        continue
      }
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ ...x, name, quote: x.quote.trim() })
    }
    return out
  }
  const roles = keep(parsed.data.roles)
  const stack = keep(parsed.data.stack)
  return { ok: true, roles, stack, dropped }
}
