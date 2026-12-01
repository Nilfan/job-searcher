import type { JobFinding } from '../../shared/search/result'
import type { DroppedJob } from '../../shared/types'
import type { AppDb } from '../db'
import { appError } from '../../shared/errors'

/**
 * A job record for a dropped candidate the user wants to keep. Only what the search reported is filled in;
 * everything else is explicitly "not verified", never invented.
 */
export function findingFromDropped(d: DroppedJob): JobFinding {
  if (!d.url) throw appError('noUrl')
  return {
    company: d.company,
    companyWebsite: null,
    companyAlreadyKnown: false,
    title: d.title ?? d.company,
    url: d.url,
    atsProvider: 'unknown',
    atsJobId: null,
    locations: d.locations.map((text) => ({ text, country: null, mode: 'unknown' })),
    liveness: { status: 'unconfirmed', reason: 'Added manually from dropped jobs; not verified', evidence: [] },
    countryFits: [],
    workAuthorization: { status: 'not_disclosed', evidence: [] },
    salaries: [],
    techStack: d.techStack,
    frontendShare: { level: 'unknown', frameworks: [], evidence: [] },
    productFit: { domain: '', userScenario: null, evidence: [] },
    experienceMatch: { matches: [], gaps: [] },
    ukraineTies: { result: 'unverified', summary: '', evidence: [] },
    suggestedBucket: 'liveness_unconfirmed',
    summary: d.summary || d.details
  }
}

/** Moves a dropped job into the jobs list (kept in "Dropped jobs" as added). Returns the job id. */
export function restoreDropped(db: AppDb, id: number, isDemo = false, now = new Date()): number {
  const dropped = db.listDropped().find((d) => d.id === id)
  if (!dropped) throw appError('notFound')
  if (dropped.restoredJobId !== null) return dropped.restoredJobId
  // The app keeps the full record when it dropped a complete job itself (company on the list).
  const finding = db.droppedFinding(id) ?? findingFromDropped(dropped)
  const { jobId } = db.upsertJob(null, finding, isDemo, true)
  db.markDroppedRestored(id, jobId, now)
  return jobId
}
