import { describe, expect, it } from 'vitest'
import { appToday, appYesterday, isTimeZone, zoneDayStart } from '../../supabase/functions/_shared/app-date.ts'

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

describe('zoneDayStart', () => {
  it("is midnight on the zone's clock, as a UTC moment", () => {
    expect(zoneDayStart('2026-10-19')).toBe('2026-10-18T22:00:00.000Z')
    expect(zoneDayStart('2026-10-19', 'UTC')).toBe('2026-10-19T00:00:00.000Z')
    expect(zoneDayStart('2026-10-19', 'Asia/Kolkata')).toBe('2026-10-18T18:30:00.000Z')
    expect(zoneDayStart('2026-01-15', 'America/New_York')).toBe('2026-01-15T05:00:00.000Z')
  })
  it('agrees with appToday on either side of it', () => {
    const start = Date.parse(zoneDayStart('2026-10-19', 'Europe/London'))
    expect(appToday(new Date(start), 'Europe/London')).toBe('2026-10-19')
    expect(appToday(new Date(start - 1), 'Europe/London')).toBe('2026-10-18')
  })
  it('follows the clocks when they change', () => {
    // London is an hour ahead of UTC in summer and level with it in winter.
    expect(zoneDayStart('2026-07-01', 'Europe/London')).toBe('2026-06-30T23:00:00.000Z')
    expect(zoneDayStart('2026-10-25', 'Europe/London')).toBe('2026-10-24T23:00:00.000Z')
    expect(zoneDayStart('2026-10-26', 'Europe/London')).toBe('2026-10-26T00:00:00.000Z')
    // Sydney is ahead of UTC, so its day starts the evening before.
    expect(zoneDayStart('2026-10-04', 'Australia/Sydney')).toBe('2026-10-03T14:00:00.000Z')
    expect(zoneDayStart('2026-10-05', 'Australia/Sydney')).toBe('2026-10-04T13:00:00.000Z')
  })
})

describe('isTimeZone', () => {
  it('takes a zone by name and nothing else', () => {
    expect(isTimeZone('Africa/Johannesburg')).toBe(true)
    expect(isTimeZone('UTC')).toBe(true)
    expect(isTimeZone('Mars/Olympus')).toBe(false)
    expect(isTimeZone("UTC'; drop")).toBe(false)
    expect(isTimeZone('')).toBe(false)
  })
})
