import { describe, expect, it } from 'vitest'
import {
  dashboardNumbers,
  monthOf,
  nextDay,
  recentMonths,
  zoneDayStartUtc,
} from '../../supabase/functions/_shared/document-dashboard.ts'

const ZONE = 'Africa/Johannesburg'

describe('day and month boundaries', () => {
  it('starts a day at the zone midnight', () => {
    expect(zoneDayStartUtc('2026-11-04', ZONE)).toBe('2026-11-03T22:00:00.000Z')
    expect(zoneDayStartUtc('2026-11-04', 'UTC')).toBe('2026-11-04T00:00:00.000Z')
    expect(nextDay('2026-12-31')).toBe('2027-01-01')
  })

  it('reads the month in the zone, and counts months back across a year', () => {
    expect(monthOf('2026-10-31T23:30:00Z', ZONE)).toBe('2026-11')
    expect(recentMonths('2026-02-10', 3)).toEqual(['2025-12', '2026-01', '2026-02'])
  })
})

describe('dashboardNumbers', () => {
  it('counts statuses, months by category, and the average days to approval', () => {
    const docs = [
      { id: 'a', status: 'approved', category: 'SOW', created_at: '2026-11-01T08:00:00Z' },
      { id: 'b', status: 'draft', category: 'SOW', created_at: '2026-11-02T08:00:00Z' },
      { id: 'c', status: 'approved', category: 'Proposal', created_at: '2026-10-01T08:00:00Z' },
      { id: 'd', status: 'draft', category: 'Proposal', created_at: '2024-01-01T08:00:00Z' },
    ]
    const approvedAt = new Map([
      ['a', '2026-11-03T08:00:00Z'],
      ['c', '2026-10-02T08:00:00Z'],
    ])
    const n = dashboardNumbers(docs, approvedAt, '2026-11-04', ZONE, 2)
    expect(n.byStatus).toEqual({ approved: 2, draft: 2 })
    expect(n.perMonth).toEqual([
      { month: '2026-10', counts: { Proposal: 1 } },
      { month: '2026-11', counts: { SOW: 2 } },
    ])
    expect(n.averageDaysToApproval).toBe(1.5)
    expect(n.approvedCount).toBe(2)
    expect(dashboardNumbers([], new Map(), '2026-11-04', ZONE).averageDaysToApproval).toBeNull()
  })
})
