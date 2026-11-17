import { describe, expect, it } from 'vitest'
import {
  buildCardFilter,
  clearFilterDims,
  clientMatches,
  dimActive,
  filterRange,
  NO_FILTERS,
  REPORT_DIM_FIELDS,
  type ReportFilters,
} from '../../src/lib/chart-filters'

// The chart filter arithmetic. It lives in src/lib so it can be tested
// without pulling in the Supabase client.

const f = (patch: Partial<ReportFilters> = {}): ReportFilters => ({ ...NO_FILTERS, ...patch })

describe('dimActive', () => {
  it('reads an empty filter as nothing set', () => {
    expect(dimActive(NO_FILTERS, ['client', 'industry', 'date'], REPORT_DIM_FIELDS)).toBe(false)
  })
  it('counts a non-empty array and a date string', () => {
    expect(dimActive(f({ industries: ['Banking'] }), ['industry'], REPORT_DIM_FIELDS)).toBe(true)
    expect(dimActive(f({ to: '2026-10-01' }), ['date'], REPORT_DIM_FIELDS)).toBe(true)
  })
  it('counts a true flag in another vocabulary', () => {
    const fields = { flag: ['on' as const] }
    expect(dimActive({ on: true }, ['flag'], fields)).toBe(true)
    expect(dimActive({ on: false }, ['flag'], fields)).toBe(false)
  })
  it('ignores dims the chart does not answer to', () => {
    expect(dimActive(f({ industries: ['Banking'] }), ['client', 'date'], REPORT_DIM_FIELDS)).toBe(false)
  })
})

describe('clearFilterDims', () => {
  it("resets only the chart's own dims", () => {
    const cleared = clearFilterDims(
      f({ industries: ['Banking'], clientIds: ['c1'], from: '2026-01-01', to: '2026-02-01' }),
      ['industry', 'date'],
      REPORT_DIM_FIELDS,
      NO_FILTERS,
    )
    expect(cleared.industries).toEqual([])
    expect(cleared.from).toBe('')
    expect(cleared.to).toBe('')
    expect(cleared.clientIds).toEqual(['c1'])
  })
})

describe('buildCardFilter', () => {
  const parts = {
    active: false,
    value: NO_FILTERS,
    dimFields: REPORT_DIM_FIELDS,
    empty: NO_FILTERS,
    render: () => null,
    onApply: () => {},
  }
  it('hides the icon when the chart answers to no dim', () => {
    expect(buildCardFilter({ ...parts, dims: [] })).toBeNull()
  })
  it("tests and clears only the chart's dims", () => {
    const card = buildCardFilter({ ...parts, dims: ['client'] })!
    expect(card.isFiltered(f({ industries: ['Banking'] }))).toBe(false)
    expect(card.isFiltered(f({ clientIds: ['c1'] }))).toBe(true)
    expect(card.clear(f({ clientIds: ['c1'], industries: ['Banking'] }))).toEqual(f({ industries: ['Banking'] }))
  })
})

describe('filterRange', () => {
  it('is today to today with no range', () => {
    const { start, end } = filterRange(NO_FILTERS)
    expect(start.toDateString()).toBe(new Date().toDateString())
    expect(end.toDateString()).toBe(new Date().toDateString())
  })
  it('opens the missing side rather than inverting the window', () => {
    const onlyTo = filterRange(f({ to: '2026-03-01' }))
    expect(onlyTo.start.getTime()).toBe(0)
    expect(onlyTo.end <= new Date('2026-03-02')).toBe(true)
    const onlyFrom = filterRange(f({ from: '2026-03-01' }))
    expect(onlyFrom.end.getTime()).toBe(8.64e15)
  })
})

describe('clientMatches', () => {
  const client = { id: 'c1', industry: 'Banking' }
  it('matches a client by id set and industry', () => {
    expect(clientMatches(client, NO_FILTERS)).toBe(true)
    expect(clientMatches(client, f({ clientIds: ['c2'] }))).toBe(false)
    expect(clientMatches(client, f({ industries: ['Mining'] }))).toBe(false)
    expect(clientMatches(client, f({ clientIds: ['c1'], industries: ['Banking'] }))).toBe(true)
  })
})
