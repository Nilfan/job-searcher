import { z } from 'zod'
import { SOURCED_FIELDS } from './company-info-constants'

/**
 * Answer of one basic-information lookup (Stage 3.6): a short, bounded look at one company. Strict for Codex
 * `outputSchema` (every field required, no extras). Unknown values are null and listed in `unknowns`.
 */

export * from './company-info-constants'

export const CompanyInfoAnswer = z.strictObject({
  identity: z.strictObject({
    /** "found": one company clearly matches; "ambiguous": several do; "not_found": none could be confirmed. */
    status: z.enum(['found', 'ambiguous', 'not_found']),
    /** Official name of the matched company; null unless found. */
    matchedName: z.string().nullable(),
    /** One or two sentences: how the company was identified, or why it could not be. */
    explanation: z.string(),
    /** For "ambiguous": the companies the name may mean. Empty otherwise. */
    candidates: z.array(z.strictObject({ name: z.string(), website: z.string().nullable(), note: z.string() }))
  }),
  /** Official website, https URL of the home page. */
  website: z.string().nullable(),
  /** What the company makes, in a few words. */
  product: z.string().nullable(),
  industry: z.string().nullable(),
  /** Kind of product: SaaS, developer tool, marketplace, consumer app, hardware, … */
  productType: z.string().nullable(),
  /** 2–3 plain sentences: what the product does and for whom. */
  description: z.string().nullable(),
  /** Only technologies a source names as used by the company's engineers; empty when not easily confirmed. */
  stack: z.array(
    z.strictObject({
      name: z.string(),
      evidence: z.array(z.strictObject({ url: z.string(), quote: z.string() }))
    })
  ),
  /** Pages actually read, with the fields each one backs. */
  sources: z.array(z.strictObject({ url: z.string(), usedFor: z.array(z.enum(SOURCED_FIELDS)) })),
  /** Names of fields that were looked for and not found. */
  unknowns: z.array(z.string())
})
export type CompanyInfoAnswer = z.infer<typeof CompanyInfoAnswer>

export function companyInfoJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(CompanyInfoAnswer, { target: 'draft-7' }) as Record<string, unknown>
  return schema
}
