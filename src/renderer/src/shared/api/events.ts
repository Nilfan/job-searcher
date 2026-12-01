import { useEffect, useLayoutEffect, useRef } from 'react'
import type { AppEvent } from '@contract/types'

/** Subscribes to events from the main process; returns the unsubscribe function. */
export function onAppEvent(listener: (event: AppEvent) => void): () => void {
  const id = window.api.onEvent(listener)
  return () => window.api.offEvent(id)
}

/** Component-scoped `onAppEvent`: subscribes once and always calls the latest handler. */
export function useAppEvent(handler: (event: AppEvent) => void): void {
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  useEffect(() => onAppEvent((event) => latest.current(event)), [])
}
