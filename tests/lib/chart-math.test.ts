import { describe, expect, it } from 'vitest'
import {
  clampSpan,
  endToEndRate,
  flattenTree,
  foldSmallest,
  leafCount,
  monthsInRange,
  OTHER_SLICE,
  timelineAxis,
  timelineBar,
  treeSpan,
} from '../../src/lib/chart-math'

// The pure helpers behind the chart templates.

describe('clampSpan', () => {
  it('passes a span through with no range', () => {
    expect(clampSpan('2026-01-01', '2026-06-30', { from: '', to: '' })).toEqual({ first: '2026-01-01', last: '2026-06-30' })
  })
  it('clamps either side to the range', () => {
    expect(clampSpan('2026-01-01', '2026-06-30', { from: '2026-03-01', to: '2026-04-30' })).toEqual({
      first: '2026-03-01',
      last: '2026-04-30',
    })
  })
  it('is null when the range misses the span', () => {
    expect(clampSpan('2026-01-01', '2026-02-28', { from: '2026-05-01', to: '' })).toBeNull()
  })
})

describe('monthsInRange', () => {
  const points = [{ key: '2026-01' }, { key: '2026-02' }, { key: '2026-03' }]
  it('keeps everything with no range', () => {
    expect(monthsInRange(points, { from: '', to: '' })).toBe(points)
  })
  it('compares on the month, so a mid-month bound keeps its month', () => {
    expect(monthsInRange(points, { from: '2026-02-15', to: '' }).map((p) => p.key)).toEqual(['2026-02', '2026-03'])
    expect(monthsInRange(points, { from: '', to: '2026-02-01' }).map((p) => p.key)).toEqual(['2026-01', '2026-02'])
  })
})

describe('foldSmallest', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `s${i}`, value: n - i }))
  it('leaves eight or fewer slices alone, in order', () => {
    const eight = rows(8).reverse()
    expect(foldSmallest(eight)).toBe(eight)
  })
  it('folds the smallest into Other past the cap', () => {
    const out = foldSmallest(rows(10))
    expect(out).toHaveLength(8)
    expect(out.slice(0, 7).map((r) => r.label)).toEqual(['s0', 's1', 's2', 's3', 's4', 's5', 's6'])
    // s7..s9 carry 3 + 2 + 1.
    expect(out[7]).toEqual({ label: OTHER_SLICE, value: 6 })
  })
  it('breaks value ties by label so the fold is stable', () => {
    const tied = [
      { label: 'b', value: 1 },
      { label: 'a', value: 1 },
      { label: 'c', value: 1 },
    ]
    expect(foldSmallest(tied, 2)).toEqual([{ label: 'a', value: 1 }, { label: OTHER_SLICE, value: 2 }])
  })
})

describe('endToEndRate', () => {
  it('multiplies the step conversions through', () => {
    expect(endToEndRate([50, 50])).toBe(25)
    expect(endToEndRate([80, 50, 25])).toBeCloseTo(10)
  })
  it('is zero with no steps', () => {
    expect(endToEndRate([])).toBe(0)
  })
})

describe('timeline tree', () => {
  type N = { id: string; from: string; to: string; children?: N[] }
  const tree: N[] = [
    {
      id: 'a',
      from: '2026-02-01',
      to: '2026-05-31',
      children: [
        { id: 'a1', from: '2026-02-01', to: '2026-03-31' },
        { id: 'a2', from: '2026-03-01', to: '2026-05-31' },
      ],
    },
    { id: 'b', from: '2025-11-15', to: '2026-01-10' },
  ]

  it('counts leaves, a leaf counting itself', () => {
    expect(leafCount(tree[0])).toBe(2)
    expect(leafCount(tree[1])).toBe(1)
  })
  it('flattens depth-first with depth, skipping collapsed subtrees', () => {
    expect(flattenTree(tree, new Set()).map(({ node, depth }) => `${node.id}:${depth}`)).toEqual(['a:0', 'a1:1', 'a2:1', 'b:0'])
    expect(flattenTree(tree, new Set(['a'])).map(({ node }) => node.id)).toEqual(['a', 'b'])
  })
  it('spans the whole tree', () => {
    expect(treeSpan(tree)).toEqual({ from: '2025-11-15', to: '2026-05-31' })
    expect(treeSpan([])).toBeNull()
  })
})

describe('timelineAxis', () => {
  const opts = { dayPx: 2, pad: 10, now: new Date(2026, 0, 11) }

  it('runs whole months, the first absorbing the gutter', () => {
    const axis = timelineAxis('2025-12-15', '2026-02-03', opts)
    expect(axis.months.map((m) => m.short)).toHaveLength(3)
    expect(axis.totalDays).toBe(31 + 31 + 28)
    expect(axis.months[0]).toMatchObject({ left: 0, width: 31 * 2 + 10 })
    expect(axis.months[1]).toMatchObject({ left: 10 + 31 * 2, width: 31 * 2 })
    expect(axis.width).toBe(10 + 90 * 2)
  })
  it('groups months into year bands', () => {
    const axis = timelineAxis('2025-12-15', '2026-02-03', opts)
    expect(axis.years.map((y) => [y.year, y.width])).toEqual([
      [2025, 31 * 2 + 10],
      [2026, 59 * 2],
    ])
  })
  it('places today, or null outside the axis', () => {
    expect(timelineAxis('2026-01-01', '2026-01-31', opts).today).toBe(10 + 10 * 2)
    expect(timelineAxis('2026-03-01', '2026-03-31', opts).today).toBeNull()
  })
  it('pads a short span with empty months to fill the pane', () => {
    const axis = timelineAxis('2026-01-01', '2026-01-31', { ...opts, minWidth: 10 + 100 * 2 })
    expect(axis.months).toHaveLength(4)
    expect(axis.totalDays).toBe(31 + 28 + 31 + 30)
  })
})

describe('timelineBar', () => {
  const axis = timelineAxis('2026-01-01', '2026-01-31', { dayPx: 2, pad: 10 })
  it('spans inclusive days from the gutter', () => {
    expect(timelineBar(axis, '2026-01-05', '2026-01-09', { dayPx: 2, pad: 10 })).toEqual({ left: 10 + 4 * 2, width: 5 * 2 })
  })
  it('clamps to the axis and keeps a minimum width', () => {
    expect(timelineBar(axis, '2025-12-01', '2026-01-02', { dayPx: 2, pad: 10 })).toEqual({ left: 10, width: 2 * 2 })
    expect(timelineBar(axis, '2026-03-01', '2026-03-05', { dayPx: 2, pad: 10, minWidth: 4 }).width).toBe(4)
  })
})
