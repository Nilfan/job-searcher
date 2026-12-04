import { describe, expect, it } from 'vitest'
import { dimReason } from '../src/renderer/src/entities/job/ui/JobAssessment'
import type { JobRow } from '../src/shared/types'
import { makeJob } from './fixtures'

/** Plan 8.1: a dimmed job row always has a reason it names; "Confirmed — Closed" only with proof of closure. */
const row = (
  over: Partial<JobRow> = {},
  liveness: JobRow['finding']['liveness']['status'] = 'open_confirmed'
): JobRow =>
  ({
    status: null,
    validity: 'open',
    validitySource: 'search',
    finding: makeJob({ liveness: { status: liveness, reason: '', evidence: [] } }),
    ...over
  }) as JobRow

describe('why a job row is dimmed', () => {
  it('confirmed closed only when the search found the posting closed', () => {
    expect(dimReason(row({ validity: 'closed' }, 'closed'))).toBe('closed_confirmed')
    expect(dimReason(row({ validity: 'closed', validitySource: 'user' }, 'unconfirmed'))).toBe('closed_user')
  })

  it('unknown or unavailable is not closed and not dimmed', () => {
    expect(dimReason(row({ validity: 'unconfirmed' }, 'unconfirmed'))).toBeNull()
    expect(dimReason(row({ validity: 'source_unavailable' }, 'source_unavailable'))).toBeNull()
    expect(dimReason(row())).toBeNull()
  })

  it('the user’s own marks name themselves', () => {
    expect(dimReason(row({ validity: 'not_found', validitySource: 'user' }))).toBe('not_found')
    expect(dimReason(row({ status: 'not_suitable' }))).toBe('not_suitable')
  })
})
