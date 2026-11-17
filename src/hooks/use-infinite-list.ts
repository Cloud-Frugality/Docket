import { useEffect, useRef, useState, type RefObject } from 'react'

/** The rise-in stagger step and its cap, matching .card-stagger-list in
 *  index.css, so a loaded batch enters the way a page of cards does. */
const STAGGER_MS = 60
const STAGGER_CAP_MS = 360

/**
 * Infinite scroll for a card grid whose data is already loaded: show a
 * screenful, then another each time the sentinel scrolls into view inside
 * `scrollRef`, so only that pane scrolls. `resetKey` starts again from the top.
 *
 * `enterDelay(index)` staggers each new batch from its own first card. The CSS
 * stagger counts from the top of the grid, which would hold a later batch back.
 */
export function useInfiniteList<T>(
  items: readonly T[],
  batchSize: number,
  scrollRef: RefObject<HTMLElement | null>,
  resetKey: string,
) {
  const batch = Math.max(1, batchSize)
  const [count, setCount] = useState(batch)
  const [batchStart, setBatchStart] = useState(0)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  // A new search or filter: back to one screenful, staggered from the top.
  const [seenKey, setSeenKey] = useState(resetKey)
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setCount(batch)
    setBatchStart(0)
  }
  // The screen got bigger than what is shown: show at least a screenful.
  if (count < batch) setCount(batch)

  const hasMore = count < items.length
  // Read by the observer, which outlives a render.
  const countRef = useRef(count)
  countRef.current = count

  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!sentinel || !root || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        setBatchStart(countRef.current)
        setCount(countRef.current + batch)
      },
      // A little ahead of the bottom, so the next cards are on their way
      // before the reader arrives.
      { root, rootMargin: '0px 0px 240px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
    // count: re-arm after each batch, so a sentinel still in view (a short
    // batch on a tall screen) asks again.
  }, [scrollRef, hasMore, batch, count])

  return {
    shown: items.slice(0, count),
    hasMore,
    sentinelRef,
    enterDelay: (index: number) => Math.min(STAGGER_CAP_MS, Math.max(0, index - batchStart) * STAGGER_MS),
  }
}
