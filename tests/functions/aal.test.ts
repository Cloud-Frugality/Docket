import { describe, expect, it } from 'vitest'
// The REAL server module (import-free), same pattern as validation/permissions.
import { isAal2, isActiveStatus, readAal } from '../../supabase/functions/_shared/aal.ts'

// Build a JWT-shaped string (header.payload.signature) whose payload is the
// base64url encoding of `claims`. The signature is irrelevant here — readAal
// only decodes the payload of an already-validated token.
function tokenWith(claims: Record<string, unknown>): string {
  const b64url = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.sig`
}

describe('readAal', () => {
  it('reads aal2', () => {
    expect(readAal(tokenWith({ sub: 'u1', aal: 'aal2' }))).toBe('aal2')
  })

  it('reads aal1', () => {
    expect(readAal(tokenWith({ sub: 'u1', aal: 'aal1' }))).toBe('aal1')
  })

  it('defaults to aal1 when the claim is missing', () => {
    expect(readAal(tokenWith({ sub: 'u1' }))).toBe('aal1')
  })

  it.each(['', 'not-a-jwt', 'a.b', 'a..c'])('fails closed to aal1 on malformed token: %s', (t) => {
    expect(readAal(t)).toBe('aal1')
  })
})

describe('isAal2', () => {
  it('is true only for aal2', () => {
    expect(isAal2(tokenWith({ aal: 'aal2' }))).toBe(true)
    expect(isAal2(tokenWith({ aal: 'aal1' }))).toBe(false)
    expect(isAal2(tokenWith({}))).toBe(false)
    expect(isAal2('garbage')).toBe(false)
  })
})

describe('isActiveStatus', () => {
  it('lets in an active profile only', () => {
    expect(isActiveStatus('active')).toBe(true)
  })

  it.each(['disabled', '', 'Active', null, undefined])('keeps out %s: disabled, or no profile at all', (status) => {
    expect(isActiveStatus(status)).toBe(false)
  })
})
