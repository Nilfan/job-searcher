import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { LimitWindow, UsageLimits } from '../shared/types'
import { spawnCodex } from './codex-cli'

const TIMEOUT_MS = 20_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** `resetsAt` units are not documented: treat small numbers as Unix seconds, large ones as milliseconds. */
function toIso(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return new Date(value < 1e12 ? value * 1000 : value).toISOString()
}

function readWindow(raw: unknown): LimitWindow | null {
  if (!isRecord(raw) || typeof raw.usedPercent !== 'number') return null
  const durationMins = typeof raw.windowDurationMins === 'number' ? raw.windowDurationMins : null
  return {
    durationMins,
    usedPercent: Math.max(0, Math.min(100, raw.usedPercent)),
    resetsAt: toIso(raw.resetsAt)
  }
}

/**
 * Parses the result of `account/rateLimits/read` (Codex app-server).
 * Uses the "codex" bucket when present, else the single-bucket view. Unknown shapes give no windows.
 */
export function parseRateLimits(result: unknown, now = new Date()): UsageLimits {
  const r = isRecord(result) ? result : {}
  const byId = isRecord(r.rateLimitsByLimitId) ? r.rateLimitsByLimitId : {}
  const snapshot = isRecord(byId.codex) ? byId.codex : isRecord(r.rateLimits) ? r.rateLimits : {}
  const windows = [readWindow(snapshot.primary), readWindow(snapshot.secondary)].filter(
    (w): w is LimitWindow => w !== null
  )
  return {
    windows: windows.sort((a, b) => (a.durationMins ?? Infinity) - (b.durationMins ?? Infinity)),
    allowed: typeof r.ordinaryUsageAllowed === 'boolean' ? r.ordinaryUsageAllowed : null,
    reached: typeof snapshot.rateLimitReachedType === 'string' ? snapshot.rateLimitReachedType : null,
    planType: typeof snapshot.planType === 'string' ? snapshot.planType : null,
    checkedAt: now.toISOString()
  }
}

/** DEMO values for `npm run dev:demo` (the 5-hour window is low, to show the warning). */
export function demoLimits(now = new Date()): UsageLimits {
  return {
    windows: [
      { durationMins: 300, usedPercent: 92, resetsAt: new Date(now.getTime() + 95 * 60_000).toISOString() },
      { durationMins: 10080, usedPercent: 41, resetsAt: new Date(now.getTime() + 4 * 86_400_000).toISOString() }
    ],
    allowed: true,
    reached: null,
    planType: 'demo',
    checkedAt: now.toISOString()
  }
}

/**
 * Asks the official Codex CLI how much of the plan's usage limits is used:
 * a short `codex app-server` session (JSON lines on stdio): initialize → initialized → account/rateLimits/read.
 * Reads limits only; does not run a model turn. `start` is replaceable in tests.
 */
export function readRateLimits(
  codexHome: string,
  start: () => ChildProcess = () => spawnCodex(['app-server'], codexHome, { stdin: true }),
  timeoutMs = TIMEOUT_MS
): Promise<UsageLimits> {
  return new Promise((resolve, reject) => {
    const child = start()
    let done = false
    let stderr = ''
    const finish = (error: Error | null, value?: UsageLimits) => {
      if (done) return
      done = true
      clearTimeout(timer)
      lines.close()
      child.stdin?.end()
      child.kill('SIGTERM')
      if (error) reject(error)
      else resolve(value!)
    }
    const send = (message: object) => child.stdin?.write(JSON.stringify(message) + '\n')
    const timer = setTimeout(() => finish(new Error('Codex app-server did not answer in time')), timeoutMs)

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000)
    })
    child.once('error', (e) => finish(e))
    child.once('exit', (code) => finish(new Error(`Codex app-server exited (${code}): ${stderr.trim().slice(-300)}`)))

    const lines = createInterface({ input: child.stdout! })
    lines.on('line', (line) => {
      let message: unknown
      try {
        message = JSON.parse(line)
      } catch {
        return // not a protocol line
      }
      if (!isRecord(message) || !('id' in message)) return // notifications are ignored
      if (isRecord(message.error)) {
        finish(new Error(String(message.error.message ?? 'Codex app-server error')))
        return
      }
      if (message.id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } })
      } else if (message.id === 2) {
        finish(null, parseRateLimits(message.result))
      }
    })

    send({
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'job-searcher', title: 'Job Searcher', version: '0.1.0' }, capabilities: null }
    })
  })
}
