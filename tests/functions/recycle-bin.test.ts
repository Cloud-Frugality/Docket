import { describe, expect, it } from 'vitest'
import { binCutoff, binScope, MAX_BIN_DAYS, parseBinDays, peopleOptions } from '../../supabase/functions/_shared/document-rules.ts'

const NONE = 0
const OWN = 1
const ALL = 2

describe('binScope', () => {
  it('is closed without Documents delete', () => {
    expect(binScope(ALL, NONE, 'me').ok).toBe(false)
  })

  it('shows every removed file to delete at All who also reads at All', () => {
    expect(binScope(ALL, ALL, 'me')).toEqual({ ok: true, uploader: null })
  })

  it('narrows to your own uploads when either level is Own', () => {
    expect(binScope(ALL, OWN, 'me')).toEqual({ ok: true, uploader: 'me' })
    expect(binScope(OWN, ALL, 'me')).toEqual({ ok: true, uploader: 'me' })
  })
})

describe('peopleOptions', () => {
  it('names each person once, sorted, with Unknown for a name that has gone', () => {
    const names = new Map([
      ['b', 'Zanele'],
      ['a', 'Ahmed'],
    ])
    expect(peopleOptions(['b', 'a', 'b', 'c'], names)).toEqual([
      { id: 'a', name: 'Ahmed' },
      { id: 'c', name: 'Unknown' },
      { id: 'b', name: 'Zanele' },
    ])
  })
})

describe('parseBinDays', () => {
  it('takes whole days, and null or empty to keep files until deleted by hand', () => {
    expect(parseBinDays(30)).toEqual({ ok: true, days: 30 })
    expect(parseBinDays('90')).toEqual({ ok: true, days: 90 })
    expect(parseBinDays(null)).toEqual({ ok: true, days: null })
    expect(parseBinDays('')).toEqual({ ok: true, days: null })
  })

  it('refuses zero, part days and anything past the limit', () => {
    expect(parseBinDays(0).ok).toBe(false)
    expect(parseBinDays(1.5).ok).toBe(false)
    expect(parseBinDays(MAX_BIN_DAYS + 1).ok).toBe(false)
    expect(parseBinDays('soon').ok).toBe(false)
  })
})

describe('binCutoff', () => {
  it('is that many days before now, so only older removals are due', () => {
    const cutoff = binCutoff(new Date('2026-11-21T10:00:00.000Z'), 30)
    expect(cutoff).toBe('2026-10-22T10:00:00.000Z')
    // Removed 31 days ago: due. Removed 29 days ago: not yet.
    expect('2026-10-21T10:00:00.000Z' < cutoff).toBe(true)
    expect('2026-10-23T10:00:00.000Z' < cutoff).toBe(false)
  })
})
