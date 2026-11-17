import { Children, isValidElement, type ReactNode } from 'react'
// Library CSS is pulled in by index.css so the dashboard overrides there stay
// later in the cascade.
import GridLayout, { type Layout, type LayoutItem } from 'react-grid-layout'

// 12 columns, drag from the grip only, resize from any edge. On mobile it's a
// single-column stack instead, since 12 columns crush charts into slivers.
const ROW_HEIGHT = 56
const GAP = 16

export function DashboardGrid({
  width,
  layout,
  onLayoutChange,
  isMobile,
  children,
}: {
  width: number
  layout: LayoutItem[]
  onLayoutChange: (next: Layout) => void
  isMobile: boolean
  children: ReactNode
}) {
  if (isMobile) {
    const slots = new Map(layout.map((item) => [item.i, item]))
    // Children.toArray prefixes keys with '.$', so strip it to match a layout slot.
    const keyOf = (child: ReactNode) =>
      isValidElement(child) ? String(child.key ?? '').replace(/^\.\$/, '') : ''
    // Stacked the way the grid reads: top to bottom, left to right.
    const ordered = Children.toArray(children).sort((a, b) => {
      const sa = slots.get(keyOf(a))
      const sb = slots.get(keyOf(b))
      return (sa?.y ?? 0) - (sb?.y ?? 0) || (sa?.x ?? 0) - (sb?.x ?? 0)
    })
    return (
      // gap-4 = GAP, so the stack keeps the grid's spacing.
      <div className="flex flex-col gap-4">
        {ordered.map((child) => {
          const h = slots.get(keyOf(child))?.h ?? 4
          return (
            // The height the grid would give it, rows plus the gaps between them.
            <div key={keyOf(child)} style={{ height: h * ROW_HEIGHT + (h - 1) * GAP }}>
              {child}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <GridLayout
      width={width}
      layout={layout}
      gridConfig={{ cols: 12, rowHeight: ROW_HEIGHT, margin: [GAP, GAP], containerPadding: [0, 0] }}
      dragConfig={{ handle: '.chart-drag-handle' }}
      resizeConfig={{ handles: ['n', 's', 'e', 'w'] }}
      onLayoutChange={onLayoutChange}
    >
      {children}
    </GridLayout>
  )
}
