import type { DataPart, DataSummary } from '@contract/data'
import type { MessageKey } from '@/shared/i18n'

type T = (key: MessageKey, params?: Record<string, string | number>) => string

/** What a clear of one part deletes and keeps, with counts, for the confirmation; `empty` = nothing to delete. */
export function describePart(
  part: DataPart,
  s: DataSummary,
  t: T
): { deletes: string[]; keeps: string[]; warning: string | null; empty: boolean } {
  const companies = () => t('data.deletes.companies', { n: s.companies.total })
  const jobs = () =>
    t('data.deletes.jobs', { n: s.jobs.total, salary: s.jobs.salaryFacts, assessments: s.jobs.assessments })
  const dropped = () => t('data.deletes.dropped', { n: s.dropped.total })
  const history = () =>
    t('data.deletes.history', { runs: s.history.runs, directions: s.history.directions, steps: s.history.steps })
  const preferences = () =>
    t('data.deletes.preferences', {
      versions: s.preferences.versions,
      custom: s.preferences.custom,
      dismissed: s.preferences.dismissed,
      industries: s.preferences.industries
    })
  const blacklist = s.companies.blacklisted ? t('data.warn.blacklist', { n: s.companies.blacklisted }) : null
  switch (part) {
    case 'companies':
      return {
        deletes: [companies()],
        keeps: [t('data.keeps.companies')],
        warning: blacklist,
        empty: s.companies.total === 0
      }
    case 'jobs':
      return { deletes: [jobs()], keeps: [t('data.keeps.jobs')], warning: null, empty: s.jobs.total === 0 }
    case 'dropped':
      return { deletes: [dropped()], keeps: [t('data.keeps.dropped')], warning: null, empty: s.dropped.total === 0 }
    case 'history':
      return {
        deletes: [history()],
        keeps: [t('data.keeps.history')],
        warning: null,
        empty: s.history.runs + s.history.directions + s.history.steps === 0
      }
    case 'preferences':
      return {
        deletes: [preferences()],
        keeps: [t('data.keeps.preferences')],
        warning: null,
        empty: s.preferences.versions + s.preferences.custom + s.preferences.dismissed + s.preferences.industries === 0
      }
    case 'schedules':
      return {
        deletes: [t('data.deletes.schedules', { n: s.schedules.total })],
        keeps: [],
        warning: null,
        empty: s.schedules.total === 0
      }
    case 'resume':
      return {
        deletes: [
          t('data.deletes.resume', { file: s.resume.fileName ?? '—' }),
          // Plan 9.1: the summary is made from the resume and goes with it.
          ...(s.resume.summary ? [t('data.deletes.resumeSummary')] : [])
        ],
        keeps: [t('data.keeps.resume')],
        warning: null,
        empty: !s.resume.present
      }
    case 'wishes':
      return {
        deletes: [t('data.deletes.wishes')],
        keeps: [t('data.keeps.wishes')],
        warning: null,
        empty: !s.wishes.set
      }
    case 'rules':
      return { deletes: [t('data.deletes.rules')], keeps: [t('data.keeps.rules')], warning: null, empty: !s.rules.set }
    case 'all':
      return {
        deletes: [
          companies(),
          jobs(),
          dropped(),
          history(),
          preferences(),
          t('data.deletes.schedules', { n: s.schedules.total }),
          t('data.deletes.profile')
        ],
        keeps: [t('data.keeps.all')],
        warning: blacklist,
        empty: false
      }
  }
}
