import { describe, expect, it } from 'vitest'
import { appToday, appYesterday } from '../../supabase/functions/_shared/app-date.ts'

// The functions' "today" is the organisation's day, so between
// midnight and 02:00 in South Africa it is already the new day, where UTC is
// still the old one.
describe('appToday', () => {
  it('is the South African date at 01:00 SAST, which UTC still calls yesterday', () => {
    const oneAmMonday = new Date('2026-10-18T23:00:00Z') // 01:00 Monday 19 Oct in SAST
    expect(oneAmMonday.toISOString().slice(0, 10)).toBe('2026-10-18')
    expect(appToday(oneAmMonday)).toBe('2026-10-19')
    expect(appYesterday(oneAmMonday)).toBe('2026-10-18')
  })
  it('agrees with UTC through the rest of the day', () => {
    const noon = new Date('2026-10-19T10:00:00Z')
    expect(appToday(noon)).toBe('2026-10-19')
  })
  it('crosses month ends correctly', () => {
    expect(appYesterday(new Date('2026-09-30T23:30:00Z'))).toBe('2026-09-30')
    expect(appToday(new Date('2026-09-30T23:30:00Z'))).toBe('2026-10-01')
  })
})

describe('appToday in another zone', () => {
  it("follows the organisation's zone, not a fixed one", () => {
    const lateLondon = new Date('2026-10-19T23:30:00Z')
    expect(appToday(lateLondon, 'Europe/London')).toBe('2026-10-20')
    expect(appToday(lateLondon, 'America/New_York')).toBe('2026-10-19')
    expect(appYesterday(lateLondon, 'America/New_York')).toBe('2026-10-18')
  })
})
