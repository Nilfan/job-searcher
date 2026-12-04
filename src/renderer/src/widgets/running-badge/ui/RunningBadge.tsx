import type { AiKind } from '@contract/ai-activity'
import { useAiActivity } from '@/entities/ai-activity'
import { useCompanyFill } from '@/entities/company'
import { useSalaryRun } from '@/entities/job'
import { usePreferences } from '@/entities/preference-profile'
import { useSearchRun } from '@/entities/search-run'
import { useI18n } from '@/shared/i18n'

/** A place in the app: a section and, for Companies / Found jobs, their tab (plan 7.4). */
export interface BadgeTarget {
  section: 'search' | 'companies' | 'jobs' | 'chat' | 'profile'
  /** Companies: 'list' | 'preferences'; Jobs: 'found' | 'dropped' | 'preferences'. */
  tab?: 'list' | 'found' | 'dropped' | 'preferences'
}

/**
 * Floating chip, bottom right over everything, while any ChatGPT request runs: a search (manual or scheduled),
 * a preference build, a company fill, a job check, a salary lookup or a chat reply. Only one runs at a time; a click opens the
 * page it belongs to.
 */
export function RunningBadge(props: { onOpen(target: BadgeTarget): void }) {
  const { t } = useI18n()
  const activity = useAiActivity()
  const { progress } = useSearchRun()
  const fill = useCompanyFill()
  const salary = useSalaryRun()
  const { states } = usePreferences()
  if (!activity) return null

  const title =
    activity.kind === 'search'
      ? activity.trigger === 'schedule'
        ? t('search.badgeScheduled')
        : t('search.badge')
      : t(`ai.kind.${activity.kind}`)
  let detail: string | null = null
  if (activity.kind === 'search') {
    const last = progress.at(-1)
    detail = last ? t(last.key, { detail: last.detail ?? '' }) : null
  } else if (activity.kind === 'company_info' && fill.items.length) {
    const done = fill.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length
    detail = t('ai.progress', { done, n: fill.items.length })
  } else if (activity.kind === 'salary' && salary.items.length) {
    const done = salary.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length
    detail = t('ai.progress', { done, n: salary.items.length })
  }

  return (
    <button
      className="running-badge"
      onClick={() => {
        // Where the request was started: a preference build opens the Preferences tab of its own section.
        const building = states.find((s) => s.building)?.kind
        const targets: Record<AiKind, BadgeTarget> = {
          search: { section: 'search' },
          preferences: { section: building === 'job' ? 'jobs' : 'companies', tab: 'preferences' },
          company_info: { section: 'companies', tab: 'list' },
          job_verify: { section: 'jobs', tab: 'found' },
          salary: { section: 'jobs', tab: 'found' },
          chat: { section: 'chat' },
          interest_areas: { section: 'profile' },
          resume_summary: { section: 'profile' },
          resume_roles: { section: 'profile' },
          directions: { section: 'search' }
        }
        props.onOpen(targets[activity.kind])
      }}
      role="status"
      aria-live="polite"
      title={t('ai.chipHint')}
    >
      <span className="spinner" aria-hidden="true" />
      <span>
        <b>{title}</b>
        {detail && <span className="running-detail">{detail}</span>}
      </span>
    </button>
  )
}
