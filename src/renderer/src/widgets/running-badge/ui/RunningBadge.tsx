import type { AiKind } from '@contract/ai-activity'
import { useAiActivity } from '@/entities/ai-activity'
import { useCompanyFill } from '@/entities/company'
import { useSearchRun } from '@/entities/search-run'
import { useI18n } from '@/shared/i18n'

/** Where each kind of request was started, so a click on the chip opens that page. */
export const AI_SECTION: Record<AiKind, 'search' | 'preferences' | 'companies' | 'jobs' | 'chat'> = {
  search: 'search',
  preferences: 'preferences',
  company_info: 'companies',
  job_verify: 'jobs',
  chat: 'chat'
}

/**
 * Floating chip, bottom right over everything, while any ChatGPT request runs: a search (manual or scheduled),
 * a preference build, a company fill, a job check or a chat reply. Only one runs at a time; a click opens the
 * page it belongs to.
 */
export function RunningBadge(props: { onOpen(section: (typeof AI_SECTION)[AiKind]): void }) {
  const { t } = useI18n()
  const activity = useAiActivity()
  const { progress } = useSearchRun()
  const fill = useCompanyFill()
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
  }

  return (
    <button
      className="running-badge"
      onClick={() => props.onOpen(AI_SECTION[activity.kind])}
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
