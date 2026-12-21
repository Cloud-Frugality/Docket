import { describe, expect, it } from 'vitest'
import { binScope, MAX_BIN_DAYS, MAX_OPENED_MONTHS, parseBinDays, parseOpenedMonths, peopleOptions, removedReadable } from '../../supabase/functions/_shared/document-rules.ts'

const NONE = 0
const OWN = 1
const ALL = 2

describe('removedReadable', () => {
  it('opens a removed file only for whoever sees it in the bin, and a live one for everyone', () => {
    expect(removedReadable(false, ALL, NONE, 'me', 'them')).toBe(true)
    expect(removedReadable(true, ALL, NONE, 'me', 'me')).toBe(false)
    expect(removedReadable(true, ALL, OWN, 'me', 'me')).toBe(true)
    expect(removedReadable(true, ALL, OWN, 'me', 'them')).toBe(false)
    expect(removedReadable(true, ALL, ALL, 'me', 'them')).toBe(true)
  })
})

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

describe('parseOpenedMonths', () => {
  it('takes whole months from 1 to 120, and null or empty for keeping them for good', () => {
    expect(parseOpenedMonths(12)).toEqual({ ok: true, months: 12 })
    expect(parseOpenedMonths('6')).toEqual({ ok: true, months: 6 })
    expect(parseOpenedMonths(null)).toEqual({ ok: true, months: null })
    expect(parseOpenedMonths('')).toEqual({ ok: true, months: null })
    expect(parseOpenedMonths(MAX_OPENED_MONTHS)).toEqual({ ok: true, months: 120 })
  })

  it('refuses anything else', () => {
    for (const raw of [0, -1, 1.5, 121, 'soon', {}]) expect(parseOpenedMonths(raw).ok).toBe(false)
  })
})
