import type { MessageKey } from '@/shared/i18n'

export type SectionId = 'search' | 'jobs' | 'companies' | 'schedule' | 'profile' | 'chat'

/**
 * Menu items switched off for now, with the tooltip that says why. Schedule: off until plan stage 12* (schedules on
 * the directed search) is done; the page and the stored schedules are kept.
 */
export const UNAVAILABLE_SECTIONS: Partial<Record<SectionId, MessageKey>> = { schedule: 'nav.scheduleLater' }

/** Left menu, top to bottom. */
export const SECTIONS: { id: SectionId; label: MessageKey }[] = [
  { id: 'search', label: 'nav.search' },
  { id: 'jobs', label: 'nav.jobs' },
  { id: 'companies', label: 'nav.companies' },
  { id: 'schedule', label: 'nav.schedule' },
  { id: 'profile', label: 'nav.profile' },
  { id: 'chat', label: 'nav.chat' }
]
