import { useCallback, useEffect, useRef, useState } from 'react'

// How many cards actually fit in a panel, so pagination only starts when the
// space runs out. Columns are read off the grid's resolved template, so the
// markup's auto-fill rule stays the one source of card width.
//
// Why this needs a cycle guard: row height is measured from the cards on
// screen, and capacity decides which cards are on screen, so a taller card can
// shrink the capacity that pulled it in:
//
//   capacity 8  → this page's tallest card is short → 3 rows fit → capacity 12
//   capacity 12 → that page includes a taller card  → 2 rows fit → capacity 8
//
// That would loop forever, so the hook remembers what it has tried and settles
// on the smaller of a repeat pair, which is the one that fits.

// Adjustments allowed before a measurement session gives up and keeps what it
// has. A real panel settles in two or three.
const MAX_ADJUSTMENTS = 12

export function useGridCapacity<C extends HTMLElement = HTMLElement>(fallback: number) {
  const containerRef = useRef<C | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [capacity, setCapacity] = useState(fallback)
  // Exposed because a loading state that counts in rows needs to know how wide
  // a row is.
  const [columns, setColumns] = useState(2)
  // The grid width the committed column count was read at. Columns only change
  // with width, so a new answer at the same width is another feedback loop: too
  // many cards raise a scrollbar, the scrollbar drops a column, fewer cards drop
  // the scrollbar. Only committing on a new width breaks that, and `steps`
  // bounds it anyway.
  const committedWidth = useRef(0)
  // Mirrors the columns state so the step budget stays outside the updater.
  // React may run an updater twice in development, spending it twice as fast.
  const currentColumns = useRef(2)

  // Mirrors the state so `measure` can stay dependency-free without reading a
  // stale capacity out of its closure.
  const current = useRef(fallback)
  // Values this measurement session has already produced. Cleared whenever the
  // panel actually changes size, so a real resize re-explores from scratch.
  const tried = useRef(new Set<number>([fallback]))
  // Cycle detection only catches a value it has seen before, so a sequence that
  // kept climbing would slip past it. That shouldn't happen, but a hard budget
  // is safer than relying on it. Reset on real resize.
  const steps = useRef(0)
  // The capacity and card height the last measurement saw. If card height moves
  // while capacity hasn't, the cards themselves changed size (a fold or new
  // data). That's a new layout, not the loop, so it starts a fresh session;
  // otherwise a repeat Collapse All would look like a cycle and keep the
  // expanded page size.
  const lastSeen = useRef<{ capacity: number; cardHeight: number } | null>(null)

  const measure = useCallback(() => {
    const container = containerRef.current
    const grid = gridRef.current
    if (!container || !grid) return

    const gridStyles = getComputedStyle(grid)
    const columns = gridStyles.gridTemplateColumns.split(' ').filter(Boolean).length
    const rowGap = parseFloat(gridStyles.rowGap) || 0
    if (columns && grid.clientWidth !== committedWidth.current && steps.current < MAX_ADJUSTMENTS) {
      committedWidth.current = grid.clientWidth
      if (columns !== currentColumns.current) {
        currentColumns.current = columns
        steps.current += 1
        setColumns(columns)
      }
    }

    // The median card height, not the tallest. Cards fold individually, so one
    // expanded card is an outlier, and using the max would halve the page. The
    // median still tracks a real change when most cards are tall.
    const cards = [...grid.children] as HTMLElement[]
    const heights = cards.map((el) => el.offsetHeight).filter((h) => h > 0).sort((a, b) => a - b)
    const cardHeight = heights.length ? heights[Math.floor(heights.length / 2)] : 0
    // Nothing rendered yet: keep the fallback rather than computing from zero.
    if (!columns || !cardHeight) return

    const seen = lastSeen.current
    if (seen && seen.capacity === current.current && seen.cardHeight !== cardHeight) {
      tried.current = new Set([current.current])
      steps.current = 0
    }
    lastSeen.current = { capacity: current.current, cardHeight }
    if (steps.current >= MAX_ADJUSTMENTS) return

    // Space the panel spends outside the grid: padding, gaps, the heading and
    // the pager. Measured, because the pager disappears at a single page and
    // the cards can have that space.
    const styles = getComputedStyle(container)
    const flexGap = parseFloat(styles.rowGap) || 0
    // Dialogs and portals measure zero, so they cost nothing and are not counted
    // as flex children for the gap arithmetic either.
    const siblings = ([...container.children] as HTMLElement[]).filter((el) => el.offsetHeight > 0)
    const taken =
      parseFloat(styles.paddingTop) +
      parseFloat(styles.paddingBottom) +
      siblings.filter((el) => el !== grid).reduce((sum, el) => sum + el.offsetHeight, 0) +
      Math.max(0, siblings.length - 1) * flexGap

    const available = container.clientHeight - taken
    const rows = Math.max(1, Math.floor((available + rowGap) / (cardHeight + rowGap)))
    const next = Math.max(1, columns * rows)

    if (next === current.current) return

    // Seen before: the measurement is cycling, so take the smaller (it fits) and
    // stop. The next pass then matches `current` and returns above.
    const settled = tried.current.has(next) ? Math.min(current.current, next) : next
    tried.current.add(next)
    if (settled === current.current) return

    steps.current += 1
    current.current = settled
    setCapacity(settled)
  }, [])

  // Runs after every render: more cards or the pager coming and going change
  // the space without the panel resizing, so a ResizeObserver wouldn't see it.
  // The cycle guard bounds it.
  useEffect(measure)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(() => {
      // A real size change invalidates what we learned at the old size.
      tried.current = new Set([current.current])
      committedWidth.current = 0
      steps.current = 0
      measure()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [measure])

  return { containerRef, gridRef, capacity, columns }
}
