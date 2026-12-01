import { useEffect, useState } from 'react'
import type { LimitsState } from '@contract/types'
import { useAppEvent } from '@/shared/api'

export interface UsageLimitsData {
  state: LimitsState | null
  loading: boolean
  refresh(): Promise<void>
}

/** Usage limits from the main process (cached there), kept up to date by its events. */
export function useUsageLimits(): UsageLimitsData {
  const [state, setState] = useState<LimitsState | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    void window.api.limits.get().then(setState)
  }, [])
  useAppEvent((e) => {
    if (e.type === 'limits_changed') setState(e.limits)
  })

  async function refresh() {
    setLoading(true)
    try {
      setState(await window.api.limits.get(true))
    } finally {
      setLoading(false)
    }
  }

  return { state, loading, refresh }
}
