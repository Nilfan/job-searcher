import { ASSESSMENT_VERSION, type ConstraintNote, type JobAssessment } from '../../shared/search/assessment'
import type { JobFinding } from '../../shared/search/result'
import type { PreferenceRef } from './prompt'

export { ASSESSMENT_VERSION }

/**
 * Stage 8: the app's assessment of one reported role, from the finding alone (no extra model call):
 * - rule fit: a violated hard rule or no candidate country → "violates"; an unclear rule, an unclear country or a
 *   demand for an existing right to work → "unclear"; otherwise "fits";
 * - confirmation: open with evidence at the source and an eligible country with evidence → "confirmed"; open
 *   without that → "partial"; anything else → "unconfirmed";
 * - interest: the model's estimate as it is, with its reasons;
 * - preferences: the ids the model cited, resolved against the run's own list; an unknown id is dropped.
 */
export function assessFinding(
  finding: JobFinding,
  refs: readonly PreferenceRef[],
  runId: number | null,
  at: string
): JobAssessment {
  const a = finding.assessment
  const notes: ConstraintNote[] = []
  if (a.hardRules.some((r) => r.status === 'violated')) notes.push('rule_violated')
  if (a.hardRules.some((r) => r.status === 'unclear')) notes.push('rule_unclear')
  const fits = finding.countryFits
  if (fits.length > 0 && fits.every((c) => c.status === 'not_eligible')) notes.push('country_none')
  else if (fits.length > 0 && !fits.some((c) => c.status === 'eligible')) notes.push('country_unclear')
  if (finding.workAuthorization.status === 'requires_existing_right_to_work') notes.push('work_auth')
  const constraintsFit =
    notes.includes('rule_violated') || notes.includes('country_none') ? 'violates' : notes.length ? 'unclear' : 'fits'

  const open = finding.liveness.status === 'open_confirmed'
  const countryEvidence = fits.some((c) => c.status === 'eligible' && c.evidence.length > 0)
  const confirmation =
    open && finding.liveness.evidence.length > 0 && countryEvidence ? 'confirmed' : open ? 'partial' : 'unconfirmed'

  const byId = new Map(refs.map((r) => [r.id.toUpperCase(), r]))
  const seen = new Set<string>()
  const preferences = a.preferences.flatMap((p) => {
    const ref = byId.get(p.id.trim().toUpperCase())
    if (!ref || seen.has(ref.id)) return []
    seen.add(ref.id)
    return [{ ...ref, effect: p.effect, reason: p.reason.trim() }]
  })

  return {
    runId,
    interest: a.interest,
    constraintsFit,
    confirmation,
    reasons: a.interestReasons
      .map((r) => r.trim())
      .filter(Boolean)
      .slice(0, 6),
    direction: a.direction,
    preferences,
    hardRules: a.hardRules,
    constraintNotes: notes,
    createdAt: at
  }
}

/** The first hard rule the role violates, for the dropped-job record; null when none. */
export function violatedRule(finding: JobFinding): { rule: string; reason: string } | null {
  const r = finding.assessment.hardRules.find((x) => x.status === 'violated')
  return r ? { rule: r.rule, reason: r.reason } : null
}
