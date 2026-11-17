import { useEffect, useRef, useState } from 'react'
import { useContainerWidth, type Layout, type LayoutItem } from 'react-grid-layout'
import { useIsMobile } from '@/hooks/use-mobile'
import { prefStorage, subscribePreferencesApplied } from '@/lib/storage-consent'

// Loads and saves a dashboard's grid layout, with guards that keep a
// half-resolved layout out of storage.

// Saved positions win, but new charts and min sizes come from the defaults, so
// a chart added later isn't stranded off-grid. A saved item smaller than the
// default's floors is rejected: react-grid-layout emits 1x1 for a child it
// can't match, and saving that would bring the charts back as slivers forever.
function trustSaved(base: LayoutItem, saved?: LayoutItem): LayoutItem {
  if (!saved) return base
  const minW = base.minW ?? 1
  const minH = base.minH ?? 1
  if (typeof saved.w !== 'number' || typeof saved.h !== 'number') return base
  if (saved.w < minW || saved.h < minH) return base
  return { ...base, ...saved }
}

function loadLayout(storageKey: string, defaults: LayoutItem[]): LayoutItem[] {
  try {
    const raw = prefStorage.getItem(storageKey)
    if (!raw) return defaults
    const saved = new Map((JSON.parse(raw) as LayoutItem[]).map((item) => [item.i, item]))
    return defaults.map((item) => trustSaved(item, saved.get(item.i)))
  } catch {
    return defaults
  }
}

export function useDashboardLayout(storageKey: string, defaults: LayoutItem[], minWidth = 0) {
  const [layout, setLayout] = useState<LayoutItem[]>(() => loadLayout(storageKey, defaults))
  // Grid animation stays off until the grid has laid out at its final size, so
  // a page doesn't visibly assemble itself on load.
  const [settled, setSettled] = useState(false)
  const { width: measuredWidth, containerRef, mounted } = useContainerWidth()
  const isMobile = useIsMobile()

  // A key change swaps the layout during render, not in an effect. The layout
  // and the grid's children must match in the same render, or the grid
  // invents 1x1 fallbacks for keys it has no entries for.
  const [loadedKey, setLoadedKey] = useState(storageKey)
  if (loadedKey !== storageKey) {
    setLoadedKey(storageKey)
    setLayout(loadLayout(storageKey, defaults))
  }

  // The account's saved copy can arrive after mount, so re-read it then.
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults
  useEffect(
    () => subscribePreferencesApplied(() => setLayout(loadLayout(storageKey, defaultsRef.current))),
    [storageKey],
  )

  // Re-settles on every key change, not just on mount, or the save guard would
  // be open while the new grid is still resolving.
  useEffect(() => {
    setSettled(false)
    const timer = setTimeout(() => setSettled(true), 300)
    return () => clearTimeout(timer)
  }, [storageKey])

  function onLayoutChange(next: Layout) {
    // Guard before adopting it, not just before saving. The grid emits layouts
    // (including 1x1 fallbacks) while still resolving, and keeping those in
    // state would make a collapse stick.
    if (!mounted || !settled) return
    const items = next.map((item) => ({ ...item }))
    setLayout(items)
    try {
      prefStorage.setItem(storageKey, JSON.stringify(items.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }))))
    } catch {
      // Storage full or blocked: the layout just won't be kept.
    }
  }

  return {
    layout,
    // Floored at minWidth so a narrow pane scrolls instead of squashing the
    // charts. Never pinned: useContainerWidth reports 1280 before it has
    // measured, and trusting that pushes the grid past the pane's edge.
    width: Math.max(measuredWidth, minWidth),
    containerRef,
    mounted,
    settled,
    isMobile,
    // Chart bodies wait for this so Recharts measures the final size and
    // animates in cleanly. On mobile the plain stack is stable at once.
    ready: isMobile ? true : mounted && settled,
    onLayoutChange,
  }
}
