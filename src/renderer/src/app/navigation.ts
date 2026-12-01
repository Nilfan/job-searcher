import type { MessageKey } from '@/shared/i18n'

export type SectionId = 'search' | 'jobs' | 'dropped' | 'schedule' | 'profile' | 'chat'

/** Left menu, top to bottom. */
export const SECTIONS: { id: SectionId; label: MessageKey }[] = [
  { id: 'search', label: 'nav.search' },
  { id: 'jobs', label: 'nav.jobs' },
  { id: 'dropped', label: 'nav.dropped' },
  { id: 'schedule', label: 'nav.schedule' },
  { id: 'profile', label: 'nav.profile' },
  { id: 'chat', label: 'nav.chat' }
]
