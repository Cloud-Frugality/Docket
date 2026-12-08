import { describe, expect, it } from 'vitest'
import { accountDetails, changesOthersDelegate, normalizePersonDetails, normalizeSigning, touchesSigning } from '../../supabase/functions/_shared/person-rules.ts'

const ME = '11111111-1111-4111-8111-111111111111'
const YOU = '22222222-2222-4222-8222-222222222222'

describe('normalizePersonDetails', () => {
  it('returns only the keys given, trimmed', () => {
    expect(normalizePersonDetails({ phone: ' +27820000001 ', countryCode: 'za' }, ME)).toEqual({
      value: { phone: '+27820000001', country_code: 'ZA' },
    })
    expect(normalizePersonDetails({}, ME)).toEqual({ value: {} })
  })

  it('takes an E.164 phone, or none', () => {
    expect(normalizePersonDetails({ phone: '+27821234567' }, ME)).toEqual({ value: { phone: '+27821234567' } })
    expect(normalizePersonDetails({ phone: '' }, ME)).toEqual({ value: { phone: '' } })
    expect(normalizePersonDetails({ phone: '082 123 4567' }, ME)).toHaveProperty('error')
  })

  it('keeps a delegate, or none, and never the person themselves', () => {
    expect(normalizePersonDetails({ delegateId: YOU }, ME)).toEqual({ value: { delegate_id: YOU } })
    expect(normalizePersonDetails({ delegateId: '' }, ME)).toEqual({ value: { delegate_id: null } })
    expect(normalizePersonDetails({ delegateId: ME }, ME)).toHaveProperty('error')
  })

  it('ignores an employing entity, which people no longer have', () => {
    expect(normalizePersonDetails({ employingEntityId: 'nope' }, ME)).toEqual({ value: {} })
  })
})

describe('normalizeSigning', () => {
  it('takes a limit, or none for no limit', () => {
    expect(normalizeSigning({ canSign: true, signingLimit: '5000000' })).toEqual({ value: { can_sign: true, signing_limit: 5000000 } })
    expect(normalizeSigning({ canSign: true, signingLimit: null })).toEqual({ value: { can_sign: true, signing_limit: null } })
  })

  it('clears the limit when signing is off, and refuses a non-positive one', () => {
    expect(normalizeSigning({ canSign: false, signingLimit: 100 })).toEqual({ value: { can_sign: false, signing_limit: null } })
    expect(normalizeSigning({ signingLimit: -1 })).toHaveProperty('error')
  })

  it('knows when a payload touches signing', () => {
    expect(touchesSigning({ canSign: true })).toBe(true)
    expect(touchesSigning({ phone: 'x' })).toBe(false)
  })
})

describe('changesOthersDelegate', () => {
  const OTHER = '33333333-3333-4333-8333-333333333333'

  it('lets a person change their own delegate', () => {
    expect(changesOthersDelegate({ callerId: ME, personId: ME, current: null, next: YOU })).toBe(false)
    expect(changesOthersDelegate({ callerId: ME, personId: ME, current: YOU, next: null })).toBe(false)
  })

  it('flags naming, changing or clearing somebody else\'s delegate', () => {
    expect(changesOthersDelegate({ callerId: ME, personId: YOU, current: null, next: ME })).toBe(true)
    expect(changesOthersDelegate({ callerId: ME, personId: YOU, current: OTHER, next: ME })).toBe(true)
    expect(changesOthersDelegate({ callerId: ME, personId: YOU, current: OTHER, next: null })).toBe(true)
  })

  it('passes a save that sends back the delegate they already have', () => {
    expect(changesOthersDelegate({ callerId: ME, personId: YOU, current: OTHER, next: OTHER })).toBe(false)
    expect(changesOthersDelegate({ callerId: ME, personId: YOU, current: null, next: null })).toBe(false)
  })

  it('flags a delegate on a person being invited', () => {
    expect(changesOthersDelegate({ callerId: ME, personId: null, current: null, next: YOU })).toBe(true)
  })
})

describe('accountDetails', () => {
  const details = { roleIds: ['r1'], expiresAt: '2027-01-01', lastSignInAtUtc: '2026-12-01T08:00:00Z' }
  it('sends roles, expiry and last sign-in only to a reader of Users & Access Roles', () => {
    expect(accountDetails(2, details)).toEqual(details)
    expect(accountDetails(0, details)).toEqual({ roleIds: [], expiresAt: null, lastSignInAtUtc: null })
  })
})
