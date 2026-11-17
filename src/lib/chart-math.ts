import {
  addDays,
  differenceInCalendarDays,
  eachMonthOfInterval,
  endOfMonth,
  getDaysInMonth,
  getYear,
  parseISO,
  startOfMonth,
} from 'date-fns'

// Chart math kept apart from the chart components so it can be unit-tested
// without loading Recharts or the Supabase client. Nothing here may import
// React, a hook, or anything under components/.

// Clamp a charted span to the filter's date range (either side optional). Null
// when the range excludes the span entirely.
export function clampSpan(
  first: string,
  last: string,
  filters: { from: string; to: string },
): { first: string; last: string } | null {
  const clampedFirst = filters.from && filters.from > first ? filters.from : first
  const clampedLast = filters.to && filters.to < last ? filters.to : last
  return clampedFirst > clampedLast ? null : { first: clampedFirst, last: clampedLast }
}

// Keep only the monthly points inside the filter's date range, compared on the
// sortable yyyy-MM key.
export function monthsInRange<T extends { key: string }>(points: T[], filters: { from: string; to: string }): T[] {
  const fromKey = filters.from ? filters.from.slice(0, 7) : ''
  const toKey = filters.to ? filters.to.slice(0, 7) : ''
  if (!fromKey && !toKey) return points
  return points.filter((p) => (!fromKey || p.key >= fromKey) && (!toKey || p.key <= toKey))
}

/** The label a pie's folded remainder wears. An aggregate, not an identity, so
 *  it takes the muted track tone rather than a ramp hue. */
export const OTHER_SLICE = 'Other'

// The ramp has eight hues, so a ninth slice would repeat the first one's
// colour. Past `max` slices the smallest fold into "Other". Input order is kept
// when nothing folds.
export function foldSmallest(rows: { label: string; value: number }[], max = 8): { label: string; value: number }[] {
  if (rows.length <= max) return rows
  const sorted = [...rows].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
  const kept = sorted.slice(0, max - 1)
  const other = sorted.slice(max - 1).reduce((sum, r) => sum + r.value, 0)
  return [...kept, { label: OTHER_SLICE, value: other }]
}

// A funnel's end-to-end rate: the step conversions (each a percentage of the
// stage before) multiplied through. Zero with no steps.
export function endToEndRate(stepRates: number[]): number {
  if (stepRates.length === 0) return 0
  return stepRates.reduce((rate, step) => (rate * step) / 100, 100)
}

// The timeline (gantt) tree. Depth lives on each node, so the renderer just
// indents by it.
export interface TreeNode<N> {
  id: string
  children?: N[]
}

/** How many leaf rows sit under a node (a leaf counts itself). */
export function leafCount<N extends TreeNode<N>>(node: N): number {
  if (!node.children || node.children.length === 0) return 1
  return node.children.reduce((sum, child) => sum + leafCount(child), 0)
}

/** Depth-first visible order, honouring which nodes are collapsed. */
export function flattenTree<N extends TreeNode<N>>(roots: N[], collapsed: Set<string>): { node: N; depth: number }[] {
  const out: { node: N; depth: number }[] = []
  const walk = (nodes: N[], depth: number) => {
    for (const node of nodes) {
      out.push({ node, depth })
      if (node.children && node.children.length > 0 && !collapsed.has(node.id)) walk(node.children, depth + 1)
    }
  }
  walk(roots, 0)
  return out
}

/** The earliest `from` and latest `to` across a whole tree, or null when empty. */
export function treeSpan<N extends TreeNode<N> & { from: string; to: string }>(roots: N[]): { from: string; to: string } | null {
  let from = ''
  let to = ''
  const walk = (nodes: N[]) => {
    for (const node of nodes) {
      if (!from || node.from < from) from = node.from
      if (!to || node.to > to) to = node.to
      if (node.children) walk(node.children)
    }
  }
  walk(roots)
  return from && to ? { from, to } : null
}

export interface TimelineAxis {
  start: Date
  totalDays: number
  /** Pixel width of the plotted span, gutter included. */
  width: number
  months: { key: string; year: number; short: string; left: number; width: number }[]
  years: { year: number; left: number; width: number }[]
  /** Pixel offset of today, or null when today falls outside the axis. */
  today: number | null
}

// Axis geometry for a timeline: whole months from the earliest to the latest
// date, offset by `pad` so bars start a little in from the frozen columns. A
// short span is padded with empty months until the axis fills `minWidth`
// rather than leaving dead space right of its last month.
export function timelineAxis(
  fromISO: string,
  toISO: string,
  { dayPx, pad, minWidth = 0, now = new Date() }: { dayPx: number; pad: number; minWidth?: number; now?: Date },
): TimelineAxis {
  const start = startOfMonth(parseISO(fromISO))
  let end = endOfMonth(parseISO(toISO))
  const minDays = minWidth > 0 ? Math.ceil((minWidth - pad) / dayPx) : 0
  if (minDays > differenceInCalendarDays(end, start) + 1) end = endOfMonth(addDays(start, minDays - 1))
  const totalDays = differenceInCalendarDays(end, start) + 1
  const months = eachMonthOfInterval({ start, end }).map((month) => ({
    key: month.toISOString(),
    year: getYear(month),
    short: month.toLocaleString('en-ZA', { month: 'short' }),
    left: pad + differenceInCalendarDays(month, start) * dayPx,
    width: getDaysInMonth(month) * dayPx,
  }))
  // The first cell absorbs the gutter so the header meets the frozen columns
  // with no gap. The pad is only there to keep bars off that border.
  if (months.length > 0) months[0] = { ...months[0], left: 0, width: months[0].width + pad }
  const years: { year: number; left: number; width: number }[] = []
  for (const month of months) {
    const last = years[years.length - 1]
    if (last && last.year === month.year) last.width += month.width
    else years.push({ year: month.year, left: month.left, width: month.width })
  }
  const todayOffset = differenceInCalendarDays(now, start)
  const today = todayOffset >= 0 && todayOffset <= totalDays ? pad + todayOffset * dayPx : null
  return { start, totalDays, width: pad + totalDays * dayPx, months, years, today }
}

/** A bar's left offset and width on a timeline axis, clamped to the axis and at
 *  least `minWidth` wide so a one-day bar still shows. */
export function timelineBar(
  axis: Pick<TimelineAxis, 'start' | 'totalDays'>,
  fromISO: string,
  toISO: string,
  { dayPx, pad, minWidth = 4 }: { dayPx: number; pad: number; minWidth?: number },
): { left: number; width: number } {
  const startDay = differenceInCalendarDays(parseISO(fromISO), axis.start)
  const endDay = differenceInCalendarDays(parseISO(toISO), axis.start) + 1
  const left = pad + Math.max(0, Math.min(startDay, axis.totalDays)) * dayPx
  const right = pad + Math.max(0, Math.min(endDay, axis.totalDays)) * dayPx
  return { left, width: Math.max(right - left, minWidth) }
}
