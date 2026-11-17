import { describe, expect, it } from 'vitest'
import {
  DIAL_CODES,
  digitsOnly,
  fromE164,
  groupNational,
  phoneError,
  toE164,
} from '@/lib/phone'
import { COUNTRIES } from '@/lib/constants'

describe('the dial code table', () => {
  it('covers every country the picker offers', () => {
    // The picker filters to countries WITH a code, so a gap here would silently
    // drop a country out of the dropdown rather than break anything loudly.
    const missing = COUNTRIES.filter((c) => !DIAL_CODES[c.code]).map((c) => c.code)
    expect(missing).toEqual([])
  })

  it('holds digits only, no plus and no spaces', () => {
    for (const [country, code] of Object.entries(DIAL_CODES)) {
      expect(code, `${country} dial code`).toMatch(/^\d{1,4}$/)
    }
  })
})

describe('toE164', () => {
  it('joins the two halves into one canonical string', () => {
    expect(toE164('27', '116369111')).toBe('+27116369111')
  })

  it('strips whatever the user typed between the digits', () => {
    expect(toE164('27', '(011) 636-9111')).toBe('+270116369111')
  })

  it('stays empty when there is no national number, so optional stays optional', () => {
    expect(toE164('27', '')).toBe('')
    expect(toE164('27', '   ')).toBe('')
  })
})

describe('fromE164', () => {
  it('splits a stored number back into country and national', () => {
    expect(fromE164('+27116369111', 'GB')).toEqual({ country: 'ZA', national: '116369111' })
  })

  it('prefers the LONGEST matching dial code', () => {
    // +2 is nobody, +27 is South Africa, +260 is Zambia. A greedy shortest
    // match would read the Zambian number as South African.
    expect(fromE164('+260971234567', 'GB').country).toBe('ZM')
    expect(fromE164('+27831234567', 'GB').country).toBe('ZA')
  })

  it('falls back rather than blanking an unparseable value', () => {
    // Nothing dials +999; keep the digits visible so they can be corrected.
    expect(fromE164('+9991234', 'ZA')).toEqual({ country: 'ZA', national: '9991234' })
  })

  it('gives the fallback country for an empty value', () => {
    expect(fromE164('', 'IE')).toEqual({ country: 'IE', national: '' })
  })
})

describe('groupNational', () => {
  // The last four together, then threes backwards from there, so a
  // Johannesburg landline reads "11 575 3269" the way people say it, not
  // "115 753 269".
  it.each([
    ['ZA landline', '115753269', '11 575 3269'],
    ['ZA landline (Cape Town)', '215099111', '21 509 9111'],
    ['ZA mobile', '821234567', '82 123 4567'],
    ['IE Dublin', '16615933', '1 661 5933'],
    ['North America', '4155552671', '415 555 2671'],
  ])('reads %s the way it is spoken', (_name, digits, expected) => {
    expect(groupNational(digits)).toBe(expected)
  })

  it('never changes the digits, only the spacing', () => {
    expect(digitsOnly(groupNational('115753269'))).toBe('115753269')
  })

  it('leaves a number too short to group alone', () => {
    expect(groupNational('12')).toBe('12')
    expect(groupNational('3269')).toBe('3269')
  })
})

describe('phoneError', () => {
  it('accepts an empty number, because the field is optional', () => {
    expect(phoneError('')).toBeNull()
  })

  it('accepts a plausible international number', () => {
    expect(phoneError('+27116369111')).toBeNull()
    expect(phoneError('+35316615933')).toBeNull()
  })

  it('refuses one with no country code', () => {
    expect(phoneError('0116369111')).not.toBeNull()
  })

  it('refuses one outside E.164 length', () => {
    expect(phoneError('+271')).not.toBeNull()
    expect(phoneError(`+${'9'.repeat(16)}`)).not.toBeNull()
    // Exactly 15 digits is the ceiling, not past it.
    expect(phoneError(`+${'9'.repeat(15)}`)).toBeNull()
  })
})

// +1 is shared by Canada, the US, Jamaica and others; the country a
// number was saved with wins the tie instead of whichever sorts first.
describe('fromE164 shared dial codes', () => {
  it('keeps a US number American', () => {
    expect(fromE164('+12125551234', 'US')).toEqual({ country: 'US', national: '2125551234' })
  })
  it('still finds the code when the fallback is somewhere else entirely', () => {
    expect(fromE164('+27116369111', 'US').country).toBe('ZA')
  })
})
