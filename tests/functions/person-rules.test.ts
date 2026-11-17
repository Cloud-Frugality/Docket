import { describe, expect, it } from 'vitest'
import { normalizePersonDetails, normalizeSigning, touchesSigning } from '../../supabase/functions/_shared/person-rules.ts'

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

  it('refuses a malformed entity id', () => {
    expect(normalizePersonDetails({ employingEntityId: 'nope' }, ME)).toHaveProperty('error')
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
