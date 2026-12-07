import { describe, expect, it } from 'vitest'
import { disposalRefusal, disposalTeams, extensionRefusal, latestRetention } from '../../supabase/functions/_shared/document-disposal.ts'

const TODAY = '2026-11-22'
const due = { archived: false, isLatest: true, onHold: false, retainUntil: '2026-11-01' }

describe('disposalRefusal', () => {
  it('lets a file past its retention go', () => {
    expect(disposalRefusal(due, [], TODAY)).toBeNull()
    expect(disposalRefusal(due, [{ onHold: false, retainUntil: null }, { onHold: false, retainUntil: '2025-01-01' }], TODAY)).toBeNull()
  })

  it('refuses a file still inside its retention', () => {
    expect(disposalRefusal({ ...due, retainUntil: '2027-01-01' }, [], TODAY)).toContain('2027-01-01')
  })

  it('refuses when an older version is still retained or on hold', () => {
    expect(disposalRefusal(due, [{ onHold: false, retainUntil: '2028-05-05' }], TODAY)).toContain('2028-05-05')
    expect(disposalRefusal(due, [{ onHold: true, retainUntil: null }], TODAY)).toContain('on hold')
  })

  it('takes the retention of an older approved version when the newest has none yet', () => {
    const newest = { ...due, retainUntil: null }
    expect(disposalRefusal(newest, [{ onHold: false, retainUntil: '2026-11-01' }, { onHold: false, retainUntil: null }], TODAY)).toBeNull()
    expect(disposalRefusal(newest, [{ onHold: false, retainUntil: '2027-03-03' }], TODAY)).toContain('2027-03-03')
  })

  it('refuses a file on hold, removed, never retained, or not the latest version', () => {
    expect(disposalRefusal({ ...due, onHold: true }, [], TODAY)).toContain('on hold')
    expect(disposalRefusal({ ...due, archived: true }, [], TODAY)).toContain('Recycle Bin')
    expect(disposalRefusal({ ...due, retainUntil: null }, [], TODAY)).toContain('no retention')
    expect(disposalRefusal({ ...due, isLatest: false }, [], TODAY)).toContain('latest version')
  })
})

describe('latestRetention', () => {
  it('is the latest day any version is retained until, or null when none is', () => {
    expect(latestRetention([{ onHold: false, retainUntil: null }, { onHold: false, retainUntil: '2030-01-01' }, { onHold: false, retainUntil: '2028-01-01' }])).toBe('2030-01-01')
    expect(latestRetention([{ onHold: false, retainUntil: null }])).toBeNull()
    expect(latestRetention([])).toBeNull()
  })
})

describe('extensionRefusal', () => {
  const file = { archived: false, retainUntil: '2026-11-01' }

  it('takes a later day that is after today', () => {
    expect(extensionRefusal(file, '2027-11-01', TODAY)).toBeNull()
  })

  it('refuses today, a day gone by, or a day no later than it has', () => {
    expect(extensionRefusal(file, TODAY, TODAY)).not.toBeNull()
    expect(extensionRefusal(file, '2026-10-01', TODAY)).not.toBeNull()
    expect(extensionRefusal({ archived: false, retainUntil: '2030-01-01' }, '2029-01-01', TODAY)).toContain('longer')
  })

  it('refuses something that is not a date', () => {
    expect(extensionRefusal(file, 'soon', TODAY)).not.toBeNull()
    // A day no month has, which would otherwise reach the database and fail there.
    expect(extensionRefusal(file, '2027-02-30', TODAY)).not.toBeNull()
    expect(extensionRefusal(file, undefined, TODAY)).not.toBeNull()
  })

  it('refuses a removed file, or one never retained', () => {
    expect(extensionRefusal({ archived: true, retainUntil: '2026-11-01' }, '2027-11-01', TODAY)).not.toBeNull()
    expect(extensionRefusal({ archived: false, retainUntil: null }, '2027-11-01', TODAY)).not.toBeNull()
  })
})

describe('disposalTeams', () => {
  it('gives a global admin every line, the ones with no team included', () => {
    expect(disposalTeams({ globalAdmin: true, teamIds: ['t1'] })).toBeNull()
  })

  it('keeps everyone else to their own teams, and to nothing with none', () => {
    expect(disposalTeams({ globalAdmin: false, teamIds: ['t1', 't2'] })).toEqual(['t1', 't2'])
    expect(disposalTeams({ globalAdmin: false, teamIds: [] })).toEqual([])
  })
})
