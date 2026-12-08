import { useEffect, useId, useRef, useState } from 'react'
import type { AiKind } from '@contract/ai-activity'
import type { AppNotification } from '@contract/notifications'
import { useAiActivity } from '@/entities/ai-activity'
import { useCompanyFill } from '@/entities/company'
import { cancelJobImport, useJobImport, useSalaryRun } from '@/entities/job'
import { dismissNotification, useNotifications } from '@/entities/notification'
import { usePreferences } from '@/entities/preference-profile'
import { useSearchRun } from '@/entities/search-run'
import { JobImportMessage } from '@/features/add-job-by-url'
import { translateError, useI18n } from '@/shared/i18n'
import { formatDateTime } from '@/shared/lib'
import { AlertIcon, CloseIcon, StopIcon } from '@/shared/ui'

/** A place in the app: a section and, for Companies / Found jobs, their tab (plan 7.4). */
export interface BadgeTarget {
  section: 'search' | 'companies' | 'jobs' | 'chat' | 'profile'
  /** Companies: 'list' | 'preferences'; Jobs: 'found' | 'dropped' | 'preferences'. */
  tab?: 'list' | 'found' | 'dropped' | 'preferences'
}

/** Whether the bottom-right badge is on screen: a task runs, or there are notifications to look at. */
export function useNotificationBadgeShown(): boolean {
  // Both hooks on every render (never behind a short-circuit).
  const activity = useAiActivity()
  const list = useNotifications()
  return activity !== null || list.length > 0
}

/**
 * The bottom-right badge and the notification center (plan 7.1, reworked by the plan 4.8 addendum).
 *
 * - While an AI task runs, the badge shows it (a search with its progress, "Checking job URL" with the link, …).
 * - Warnings and errors of finished tasks accumulate for the current run of the app (kept in main): successful tasks
 *   and Stops add nothing. With such entries the badge stays after the task ends.
 * - A click opens the center upwards from the corner: the running task (with Stop for an import by URL and a link to
 *   its page) and the entries oldest → newest. "Close" (or Escape) folds it; nothing is deleted or stopped. It is not
 *   modal: the rest of the window stays usable.
 */
export function NotificationCenter(props: { onOpen(target: BadgeTarget): void }) {
  const { t, locale } = useI18n()
  const activity = useAiActivity()
  const list = useNotifications()
  const importing = useJobImport()
  const { progress } = useSearchRun()
  const fill = useCompanyFill()
  const salary = useSalaryRun()
  const { states } = usePreferences()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const badgeRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Opened: the newest entry (at the bottom) is in view.
  useEffect(() => {
    if (open) listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  }, [open, list.length])

  // Escape folds the open center wherever the focus is, unless a modal dialog is open (Escape belongs to it).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      setOpen(false)
      badgeRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!activity && list.length === 0 && !open) return null

  const taskTitle = (kind: AiKind) => t(kind === 'job_import' ? 'notices.checkingUrl' : `ai.kind.${kind}`)
  const title = activity
    ? activity.kind === 'search'
      ? activity.trigger === 'schedule'
        ? t('search.badgeScheduled')
        : t('search.badge')
      : taskTitle(activity.kind)
    : t('notices.title')
  let detail: string | null = null
  if (activity?.kind === 'search') {
    const last = progress.at(-1)
    detail = last ? t(last.key, { detail: last.detail ?? '' }) : null
  } else if (activity?.kind === 'job_import') {
    detail = importing.running?.url ?? null
  } else if (activity?.kind === 'company_info' && fill.items.length) {
    const done = fill.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length
    detail = t('ai.progress', { done, n: fill.items.length })
  } else if (activity?.kind === 'salary' && salary.items.length) {
    const done = salary.items.filter((i) => i.state !== 'queued' && i.state !== 'running').length
    detail = t('ai.progress', { done, n: salary.items.length })
  }
  const errors = list.filter((n) => n.level === 'error').length

  /** Where the running task was started (plan 7.1): a preference build opens the Preferences tab of its section. */
  function goToTask(kind: AiKind) {
    const building = states.find((s) => s.building)?.kind
    const targets: Record<AiKind, BadgeTarget> = {
      search: { section: 'search' },
      preferences: { section: building === 'job' ? 'jobs' : 'companies', tab: 'preferences' },
      company_info: { section: 'companies', tab: 'list' },
      job_verify: { section: 'jobs', tab: 'found' },
      job_import: { section: 'jobs', tab: 'found' },
      salary: { section: 'jobs', tab: 'found' },
      chat: { section: 'chat' },
      interest_areas: { section: 'profile' },
      resume_summary: { section: 'profile' },
      resume_roles: { section: 'profile' },
      directions: { section: 'search' }
    }
    props.onOpen(targets[kind])
  }

  /**
   * Plan 4.8: removes one entry (its ×). The center stays open and the running task is untouched. The focus goes to
   * the × of the entry that takes its place (the next one, else the previous one), or to Close when none is left.
   */
  async function dismiss(id: number) {
    const at = list.findIndex((n) => n.id === id)
    const neighbour = list[at + 1] ?? list[at - 1] ?? null
    await dismissNotification(id)
    requestAnimationFrame(() => {
      const next = neighbour ? document.getElementById(`notice-dismiss-${neighbour.id}`) : null
      ;(next ?? closeRef.current)?.focus()
    })
  }

  function fold() {
    setOpen(false)
    badgeRef.current?.focus()
  }

  return (
    <>
      {open && (
        <section id={panelId} className="notice-center" aria-label={t('notices.title')}>
          <header className="notice-head">
            <h3>{t('notices.title')}</h3>
            <button ref={closeRef} className="small" onClick={fold}>
              {t('notices.close')}
            </button>
          </header>
          {activity && (
            <div className="notice-running" role="status">
              <span className="spinner" aria-hidden="true" />
              <div>
                <b>{title}</b>
                {detail && <div className="notice-url">{detail}</div>}
                <div className="toolbar">
                  <button className="link" onClick={() => goToTask(activity.kind)}>
                    {t('notices.goToTask')}
                  </button>
                  {activity.kind === 'job_import' && (
                    <button className="danger-outline stop-button" onClick={() => void cancelJobImport()}>
                      <StopIcon />
                      {t('fill.stop')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {list.length === 0 ? (
            <p className="muted small notice-empty">{t('notices.empty')}</p>
          ) : (
            <ol className="notice-list" ref={listRef}>
              {list.map((n) => (
                <NoticeItem
                  key={n.id}
                  notice={n}
                  locale={locale}
                  onOpenJob={fold}
                  onDismiss={() => void dismiss(n.id)}
                  title={taskTitle(n.kind)}
                />
              ))}
            </ol>
          )}
        </section>
      )}
      <button
        ref={badgeRef}
        className={`running-badge${activity ? '' : ' idle'}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={t('notices.hint')}
      >
        {activity ? <span className="spinner" aria-hidden="true" /> : <AlertIcon />}
        <span className="running-text">
          <b>{title}</b>
          {detail && <span className="running-detail">{detail}</span>}
        </span>
        {list.length > 0 && (
          <span
            className={`notice-count${errors ? ' has-error' : ''}`}
            aria-label={t('notices.count', { n: list.length })}
          >
            {list.length}
          </span>
        )}
      </button>
    </>
  )
}

/** One finished task's warning or error: kind, time, the task, its link, and what it said. */
function NoticeItem(props: {
  notice: AppNotification
  title: string
  locale: string
  onOpenJob(): void
  onDismiss(): void
}) {
  const { t } = useI18n()
  const n = props.notice
  return (
    <li className={`notice ${n.level}`}>
      <button
        id={`notice-dismiss-${n.id}`}
        className="icon notice-dismiss"
        aria-label={t('notices.dismiss')}
        title={t('notices.dismiss')}
        onClick={props.onDismiss}
      >
        <CloseIcon />
      </button>
      <div className="notice-meta">
        <span className={`badge ${n.level === 'error' ? 'bad' : 'warn'}`}>
          {t(n.level === 'error' ? 'notices.error' : 'notices.warning')}
        </span>
        <time dateTime={n.finishedAt} className="muted small">
          {formatDateTime(n.finishedAt, props.locale)}
        </time>
      </div>
      <b className="notice-title">{n.kind === 'job_import' ? t('ai.kind.job_import') : props.title}</b>
      {n.url && (
        <a className="notice-url" href={n.url} target="_blank" rel="noreferrer">
          {n.url}
        </a>
      )}
      {n.jobImport && <JobImportMessage result={n.jobImport} onOpenJob={props.onOpenJob} />}
      {n.error !== null && (
        <p className="notice-body">{translateError(t, n.error, props.locale) || t('notices.noText')}</p>
      )}
      {n.items.length > 0 && (
        <ul className="notice-body">
          {n.items.map((item, i) => (
            <li key={i}>
              <b>{item.name}</b>: {item.message ? translateError(t, item.message, props.locale) : t('notices.noText')}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
