import { useEffect, useRef } from 'react'

/**
 * Unsaved changes of a page (plan 7.6). A page with a draft registers itself under a key (its section); the shell
 * asks before leaving that section while the draft differs from what is saved, and the main process asks before a
 * real quit. Hiding the window to the tray keeps the page, so it needs no question.
 */
interface Guard {
  unsaved: boolean
  discard(): void
}

const guards = new Map<string, Guard>()
let reported = false

/** Tells the main process when the answer to "any unsaved changes?" changes. */
function report(): void {
  const unsaved = [...guards.values()].some((g) => g.unsaved)
  if (unsaved === reported) return
  reported = unsaved
  window.api.app.setUnsavedChanges(unsaved)
}

/** Registers the page's draft state; `discard` drops the draft when the user leaves without saving. */
export function useLeaveGuard(key: string, unsaved: boolean, discard: () => void): void {
  const discardRef = useRef(discard)
  discardRef.current = discard
  useEffect(() => {
    guards.set(key, { unsaved, discard: () => discardRef.current() })
    report()
  }, [key, unsaved])
  useEffect(
    () => () => {
      guards.delete(key)
      report()
    },
    [key]
  )
}

/** True when leaving the page registered under `key` would lose changes. */
export function hasUnsavedChanges(key: string): boolean {
  return guards.get(key)?.unsaved === true
}

/** Drops the draft of the page under `key` (after "Leave without saving"). */
export function discardUnsavedChanges(key: string): void {
  guards.get(key)?.discard()
}
