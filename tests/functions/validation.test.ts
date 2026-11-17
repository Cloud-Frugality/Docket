import { describe, expect, it } from 'vitest'
// The REAL server module, not a pinned copy: _shared/validation.ts has no
// imports of its own, so the edge functions and this suite exercise the exact
// same code. The client-side mirrors (resource dialog's PERSON_NAME_RE, the
// dialogs' zod refinements) must keep agreeing with these rules.
import {
  expiryForSave,
  isCountryCode,
  isDisplayName,
  isEmail,
  isPersonName,
  isUuid,
  MAX_NAME,
  overMaxLength,
} from '../../supabase/functions/_shared/validation.ts'

describe('isPersonName', () => {
  it.each(['Alice', 'José Álvarez', "O'Brien", 'Van Heerden', 'J. R. Smith', 'Anne-Marie'])(
    'accepts real names: %s',
    (name) => expect(isPersonName(name)).toBe(true),
  )

  it.each(['J0hn', 'Alice;DROP TABLE resources', '', '   ', '-lead', '123', "'quoted", 'a@b'])(
    'rejects digits, symbols, and non-letter starts: %s',
    (name) => expect(isPersonName(name)).toBe(false),
  )
})

describe('isDisplayName', () => {
  it.each(['NTT (Pty) Ltd', 'Phase 2', 'A', '2026 Rollout — Phase 2'])(
    'accepts business names with digits/punctuation: %s',
    (name) => expect(isDisplayName(name)).toBe(true),
  )

  it('rejects names that say nothing (punctuation only, blank)', () => {
    expect(isDisplayName('???')).toBe(false)
    expect(isDisplayName('---')).toBe(false)
    expect(isDisplayName('')).toBe(false)
    expect(isDisplayName('   ')).toBe(false)
  })

  it('rejects control characters', () => {
    expect(isDisplayName('has' + String.fromCharCode(0) + 'null')).toBe(false)
    expect(isDisplayName('line\nbreak')).toBe(false)
  })
})

describe('isUuid', () => {
  it('accepts well-formed UUIDs in either case', () => {
    expect(isUuid('3891e0e1-4dfe-4ff5-a001-11183a97d56c')).toBe(true)
    expect(isUuid('3891E0E1-4DFE-4FF5-A001-11183A97D56C')).toBe(true)
  })

  it('rejects malformed values and non-strings', () => {
    expect(isUuid('not-a-uuid')).toBe(false)
    expect(isUuid('3891e0e1-4dfe-4ff5-a001')).toBe(false)
    expect(isUuid(42)).toBe(false)
    expect(isUuid(null)).toBe(false)
  })
})

describe('isCountryCode / overMaxLength', () => {
  it('takes exactly two letters, any case', () => {
    expect(isCountryCode('ZA')).toBe(true)
    expect(isCountryCode('za')).toBe(true)
    expect(isCountryCode('ZAF')).toBe(false)
    expect(isCountryCode('1A')).toBe(false)
    expect(isCountryCode(2)).toBe(false)
  })

  it('flags only strings PAST the cap — the boundary itself is allowed', () => {
    expect(overMaxLength('a'.repeat(MAX_NAME), MAX_NAME)).toBe(false)
    expect(overMaxLength('a'.repeat(MAX_NAME + 1), MAX_NAME)).toBe(true)
  })
})

describe('expiryForSave', () => {
  const TODAY = '2026-08-06'

  it('drops a lapsed expiry when reactivating, so the hourly cron cannot undo the save', () => {
    expect(expiryForSave(false, '2026-07-01', TODAY)).toBeNull()
  })

  it('keeps an expiry of TODAY — the cron only disables once the date is past', () => {
    expect(expiryForSave(false, TODAY, TODAY)).toBe(TODAY)
  })

  it('keeps a future expiry untouched', () => {
    expect(expiryForSave(false, '2026-11-30', TODAY)).toBe('2026-11-30')
  })

  it('leaves a lapsed expiry alone when SUSPENDING — it is why the account is off', () => {
    expect(expiryForSave(true, '2026-07-01', TODAY)).toBe('2026-07-01')
  })

  it('passes "no expiry" through either way', () => {
    expect(expiryForSave(false, null, TODAY)).toBeNull()
    expect(expiryForSave(true, null, TODAY)).toBeNull()
  })

  it('compares by date, not string length or month/day digits', () => {
    // 2026-09-02 is later than 2026-08-06 despite sorting oddly digit-by-digit
    // if the parts were compared as numbers rather than the padded whole.
    expect(expiryForSave(false, '2026-09-02', TODAY)).toBe('2026-09-02')
    expect(expiryForSave(false, '2025-12-31', TODAY)).toBeNull()
    expect(expiryForSave(false, '2026-08-05', TODAY)).toBeNull()
    expect(expiryForSave(false, '2026-08-07', TODAY)).toBe('2026-08-07')
  })
})

describe('isEmail', () => {
  it('accepts the loose something@something.tld shape', () => {
    expect(isEmail('jane.mokoena@example.com')).toBe(true)
    expect(isEmail("o'brien+tag@sub.example.co.za")).toBe(true)
  })

  it('refuses an address with no @, no dot after it, or whitespace', () => {
    expect(isEmail('jane.example.com')).toBe(false)
    expect(isEmail('jane@example')).toBe(false)
    expect(isEmail('jane mokoena@example.com')).toBe(false)
    expect(isEmail('')).toBe(false)
  })
})
