import { describe, expect, it } from 'vitest'
import { foldSmallest, OTHER_SLICE } from '../../src/lib/chart-math'

// The pure helper behind the donut chart.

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
