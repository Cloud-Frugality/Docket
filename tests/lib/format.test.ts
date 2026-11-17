import { describe, expect, it } from 'vitest'
import { formatDate, formatMoneyInput, parseMoneyInput, setDateSettings } from '../../src/lib/format'

describe('formatMoneyInput', () => {
  it('groups thousands so a big number stays readable', () => {
    expect(formatMoneyInput('250000')).toBe('250 000')
    expect(formatMoneyInput('1000000')).toBe('1 000 000')
    expect(formatMoneyInput('999')).toBe('999')
    expect(formatMoneyInput('1000')).toBe('1 000')
  })

  it('regroups something already formatted, so retyping never doubles the gaps', () => {
    expect(formatMoneyInput('250 000')).toBe('250 000')
    expect(formatMoneyInput('1 000 0')).toBe('10 000')
  })

  it('keeps a decimal part, capped at cents', () => {
    expect(formatMoneyInput('250000.5')).toBe('250 000.5')
    expect(formatMoneyInput('250000.55')).toBe('250 000.55')
    expect(formatMoneyInput('250000.5555')).toBe('250 000.55')
  })

  it('survives mid-typing states rather than fighting them', () => {
    // A trailing separator has to stay, or the next keystroke can never land.
    expect(formatMoneyInput('250.')).toBe('250.')
    expect(formatMoneyInput('.')).toBe('0.')
    expect(formatMoneyInput('.5')).toBe('0.5')
  })

  it('takes a comma as a decimal separator too', () => {
    expect(formatMoneyInput('250000,5')).toBe('250 000.5')
  })

  it('drops anything that is not a number', () => {
    expect(formatMoneyInput('R 250 000')).toBe('250 000')
    expect(formatMoneyInput('abc')).toBe('')
    expect(formatMoneyInput('')).toBe('')
  })

  it('only honours the first separator', () => {
    expect(formatMoneyInput('1.2.3')).toBe('1.23')
  })
})

describe('parseMoneyInput', () => {
  it('reads the number back out of a formatted string', () => {
    expect(parseMoneyInput('250 000')).toBe(250000)
    expect(parseMoneyInput('250 000.55')).toBe(250000.55)
    expect(parseMoneyInput('999')).toBe(999)
  })

  it('round-trips whatever the formatter produced', () => {
    for (const raw of ['250000', '1000000.5', '0', '7']) {
      expect(parseMoneyInput(formatMoneyInput(raw))).toBe(Number(raw))
    }
  })

  it('treats an empty or separator-only field as no value, not zero', () => {
    // The difference matters: null clears the column, 0 is a real amount.
    expect(parseMoneyInput('')).toBeNull()
    expect(parseMoneyInput('.')).toBeNull()
    expect(parseMoneyInput('abc')).toBeNull()
  })

  it('reads a genuine zero as zero', () => {
    expect(parseMoneyInput('0')).toBe(0)
  })
})

describe('formatDate', () => {
  it("prints a date in the organisation's format, on the day it names", () => {
    setDateSettings({ dateFormat: 'dd MMM yyyy', timeZone: 'Africa/Johannesburg' })
    expect(formatDate('2026-10-31')).toBe('31 Oct 2026')
    setDateSettings({ dateFormat: 'MM/dd/yyyy', timeZone: 'America/New_York' })
    expect(formatDate('2026-10-31')).toBe('10/31/2026')
    setDateSettings({ dateFormat: 'yyyy-MM-dd', timeZone: 'UTC' })
    expect(formatDate('2026-01-01T00:00:00Z')).toBe('2026-01-01')
    expect(formatDate(null)).toBe('-')
  })
})
