import { useEffect, useState } from 'react'
import type { LimitsState } from '@contract/types'
import { useAppEvent } from '@/shared/api'

/**
 * Plan 8.2: Claude's subscription limits as the CLI reported them with the last answer. They cannot be read without a
 * request, so there is no refresh: they change after each answer (event `claude_limits_changed`).
 */
export function useClaudeLimits(): LimitsState | null {
  const [state, setState] = useState<LimitsState | null>(null)
  useEffect(() => {
    void window.api.claude.limits().then(setState)
  }, [])
  useAppEvent((e) => {
    if (e.type === 'claude_limits_changed') setState(e.limits)
  })
  return state
}
