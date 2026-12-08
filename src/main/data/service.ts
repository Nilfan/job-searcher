import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { BLOCKED_BY, DATA_PARTS, type DataPart, type DataSummary } from '../../shared/data'
import { appError } from '../../shared/errors'
import type { AiGate } from '../ai-gate'
import type { AppDb } from '../db'

/** Events without payload that tell windows to reload a part. */
export type Changed =
  | 'jobs_changed'
  | 'companies_changed'
  | 'dropped_changed'
  | 'history_changed'
  | 'preferences_changed'
  | 'interest_areas_changed'
  | 'schedules_changed'
  | 'profile_changed'

/** Windows that must reload after a part is cleared. */
const EVENTS: Record<DataPart, Changed[]> = {
  companies: ['companies_changed', 'jobs_changed', 'preferences_changed'],
  jobs: ['jobs_changed', 'companies_changed', 'dropped_changed', 'preferences_changed'],
  dropped: ['dropped_changed'],
  history: ['history_changed', 'schedules_changed', 'dropped_changed'],
  preferences: ['preferences_changed', 'interest_areas_changed'],
  resume: ['profile_changed'],
  wishes: ['profile_changed'],
  rules: ['profile_changed'],
  schedules: ['schedules_changed'],
  all: [
    'jobs_changed',
    'companies_changed',
    'dropped_changed',
    'history_changed',
    'preferences_changed',
    'interest_areas_changed',
    'schedules_changed',
    'profile_changed'
  ]
}

export interface DataServiceDeps {
  db: AppDb
  gate: AiGate
  /** Folder with the stored copies of uploaded resume files. */
  resumeDir: string
  broadcast: (type: Changed) => void
}

/**
 * Clearing data on the user's explicit request (Stage 3.9). Refuses while a ChatGPT task that reads or writes the
 * part is running (E:dataBusy), so a request that ends afterwards cannot bring the deleted data
 * back. After clearing, every window reloads.
 */
export class DataService {
  constructor(private readonly deps: DataServiceDeps) {}

  summary(): DataSummary {
    return this.deps.db.dataSummary()
  }

  /** Throws E:dataBusy when a running task blocks this part. */
  private checkFree(part: DataPart): void {
    const running = this.deps.gate.current
    if (running && BLOCKED_BY[part].includes(running.kind)) throw appError('dataBusy')
  }

  clear(part: DataPart): void {
    if (!DATA_PARTS.includes(part)) throw appError('badId')
    this.checkFree(part)
    const { db } = this.deps
    switch (part) {
      case 'companies':
        db.clearCompanies()
        break
      case 'jobs':
        db.clearJobs()
        break
      case 'dropped':
        db.clearDropped()
        break
      case 'history':
        db.clearHistory()
        break
      case 'preferences':
        db.clearAllPreferences()
        break
      case 'resume':
        db.clearResume()
        this.removeResumeFiles()
        break
      case 'wishes':
        db.clearWishes()
        break
      case 'rules':
        db.clearCriteria()
        break
      case 'schedules':
        db.clearSchedules()
        break
      case 'all':
        db.clearAll()
        this.removeResumeFiles()
        break
    }
    this.announce(part)
  }

  deleteCompany(id: number): void {
    this.checkFree('companies')
    this.deps.db.deleteCompany(id)
    this.announce('companies')
  }

  deleteJob(id: number): void {
    this.checkFree('jobs')
    this.deps.db.deleteJob(id)
    this.announce('jobs')
  }

  private announce(part: DataPart): void {
    for (const type of EVENTS[part]) this.deps.broadcast(type)
  }

  /** The stored copies of uploaded resumes; the folder itself stays. */
  private removeResumeFiles(): void {
    let names: string[] = []
    try {
      names = readdirSync(this.deps.resumeDir)
    } catch {
      return
    }
    for (const name of names) rmSync(join(this.deps.resumeDir, name), { force: true, recursive: true })
  }
}
