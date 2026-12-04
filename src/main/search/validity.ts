import type { JobValidity } from '../../shared/search/feedback'
import type { JobFinding } from '../../shared/search/result'

/**
 * Stage 7: what a checked posting says about the job itself, kept apart from interest and the user's status:
 * - closed (positive evidence that applications are no longer accepted);
 * - source unavailable (the posting could not be opened) vs. unconfirmed (read, but nothing confirms it is open);
 * - wrong location: the role is open, but not available in any of the candidate's countries;
 * - open.
 * A duplicate is recognized by the app itself (same ATS id or URL) and is never a separate job.
 */
export function findingValidity(finding: JobFinding): JobValidity {
  switch (finding.liveness.status) {
    case 'closed':
      return 'closed'
    case 'source_unavailable':
      return 'source_unavailable'
    case 'unconfirmed':
      return 'unconfirmed'
    case 'open_confirmed': {
      const fits = finding.countryFits
      return fits.length > 0 && fits.every((c) => c.status === 'not_eligible') ? 'wrong_location' : 'open'
    }
  }
}

/** Validity that carries no positive evidence: it never replaces a validity the user set by hand. */
export const WEAK_VALIDITY: readonly JobValidity[] = ['unconfirmed', 'source_unavailable']

/**
 * A job stored as an example only, outside the active selection: closed, or not available in any of the
 * candidate's countries. It does not count toward a run's job limit.
 */
export function isExampleOnly(validity: JobValidity): boolean {
  return validity === 'closed' || validity === 'wrong_location'
}
