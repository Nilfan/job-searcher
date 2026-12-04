import { StoredJobFinding, type JobFinding } from '../../shared/search/result'
import type { JobUpdate, JobUpdateField } from '../../shared/types'

/**
 * Stage 6 (plan 6.3): what changed significantly in a job found again. Only facts a person would act on are
 * compared; the order of lists, letter case and fresh "checked at" dates are not a change. Seeing the same
 * posting again with the same content gives an empty list: that is not an update.
 */
export function jobUpdates(stored: unknown, next: JobFinding): JobUpdate[] {
  const parsed = StoredJobFinding.safeParse(stored)
  if (!parsed.success) return []
  const prev = parsed.data
  const out: JobUpdate[] = []
  const add = (field: JobUpdateField, a: string[], b: string[]) => {
    const key = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toLowerCase()).filter(Boolean))].sort().join('\n')
    if (key(a) !== key(b)) out.push({ field, from: a.join('; ') || '—', to: b.join('; ') || '—' })
  }
  add('title', [prev.title], [next.title])
  add('liveness', [prev.liveness.status], [next.liveness.status])
  add(
    'locations',
    prev.locations.map((l) => l.text),
    next.locations.map((l) => l.text)
  )
  add('salary', prev.salaries.map(salaryText), next.salaries.map(salaryText))
  add('techStack', prev.techStack, next.techStack)
  add('workAuthorization', [prev.workAuthorization.status], [next.workAuthorization.status])
  return out
}

function salaryText(s: JobFinding['salaries'][number]): string {
  const range =
    s.min !== null && s.max !== null && s.min !== s.max ? `${s.min}–${s.max}` : String(s.min ?? s.max ?? '?')
  return `${range} ${s.currency}/${s.period} ${s.component} (${s.country})`
}
