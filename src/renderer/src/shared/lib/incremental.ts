import { useEffect, useRef, useState } from 'react'

/**
 * An endless list over items already in memory: renders the first `step` items and adds `step` more whenever
 * the sentinel (an element after the last rendered item) scrolls into view of the scroll container.
 * Starts again from the first batch when `resetKey` changes (e.g. a new filter or search text).
 */
export function useIncrementalList<T>(items: T[], step: number, resetKey: string) {
  const [limit, setLimit] = useState(step)
  const rootRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLTableRowElement>(null)
  const hasMore = items.length > limit

  useEffect(() => {
    setLimit(step)
    rootRef.current?.scrollTo({ top: 0 })
  }, [resetKey, step])

  useEffect(() => {
    const root = rootRef.current
    const sentinel = sentinelRef.current
    if (!root || !sentinel || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + step)
      },
      // Load the next batch a little before the end is reached.
      { root, rootMargin: '0px 0px 300px 0px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, step, limit])

  return { shown: items.slice(0, limit), hasMore, rootRef, sentinelRef }
}
