/**
 * User-facing errors cross the IPC boundary as `E:<code>` or `E:<code>|<detail>`,
 * so the renderer can show them in the selected language. Detail is raw text (e.g. Codex's own message).
 */
export const ERROR_CODES = [
  'searchBusy',
  'signInFirst',
  'needResumeOrWishes',
  'needCountry',
  'schemaFailedTwice',
  'cancelled',
  'timeout',
  'usageLimit',
  'notLoggedIn',
  'network',
  'noAnswer',
  'unknownCurrency',
  'unknownStatus',
  'badId',
  'badDate',
  'resumeType',
  'resumeTooBig',
  'resumeNoText',
  'resumeEmpty',
  'resumeTooLong',
  'chatBusy',
  'chatStopped',
  'recentRun',
  'promptExpired',
  'noUrl',
  'badSchedule',
  'notFound',
  'offlineToolUsed',
  'badRating',
  'badValidity',
  'companyNameEmpty',
  'companyNameTooLong',
  'companyExists',
  'preferencesBusy',
  'preferenceEmpty',
  'preferenceTooLong',
  'preferencesFull',
  'companyInfoBusy',
  'badUrl',
  'verifyBusy',
  'aiBusy',
  'dataBusy',
  'notManualExclusion',
  'interestAreaEmpty',
  'interestAreaTooLong',
  'interestAreaExists',
  'areaSuggestionGone',
  'badMaxJobs',
  'directionEmpty',
  'directionNotPicked',
  'needResume',
  'promptTooLong',
  'resumeRequired',
  'salaryBusy',
  // Plan 9.1: the resume summary.
  'summaryEmpty',
  'summaryTooLong',
  'summaryNeedsResume',
  // Plan 4.8: adding a job by URL. "badJobUrl|<problem>": empty, notUrl, scheme, tooLong. "importUnconfirmed": the
  // answer claimed a posting without showing it was read.
  'badJobUrl',
  'importUnconfirmed',
  // Plan 8.2: Claude Code is not found, not signed in, or not signed in with a claude.ai subscription.
  'claudeUnavailable'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export function errorMessage(code: ErrorCode, detail?: string): string {
  return detail ? `E:${code}|${detail}` : `E:${code}`
}

export function appError(code: ErrorCode, detail?: string): Error {
  return new Error(errorMessage(code, detail))
}

export function parseErrorMessage(message: string): { code: ErrorCode; detail: string | null } | null {
  const m = message.match(/E:([A-Za-z]+)(?:\|([\s\S]*))?/)
  if (!m) return null
  const code = ERROR_CODES.find((c) => c === m[1])
  return code ? { code, detail: m[2] ?? null } : null
}

/** Progress steps of a search run, translated in the renderer. */
export type ProgressKey =
  | 'sent'
  | 'repair'
  | 'done'
  | 'webSearch'
  | 'opened'
  | 'fake'
  // Stage 6: batches. "plan": the planned directions; "batch": "n/max"; "candidates": processed so far;
  // "accepted": "new/limit"; "stop": the stop reason key.
  | 'plan'
  | 'batch'
  | 'candidates'
  | 'accepted'
  | 'stop'
  // Plan 8.1: what the current batch checks: "direction|text", "next|text" or "auto|".
  | 'focus'
