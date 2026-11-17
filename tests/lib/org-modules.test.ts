import { describe, expect, it } from 'vitest'
import { entityOn, placeholderOn, rateCardOn } from '@/lib/org-modules'
import { BUILTIN_PLACEHOLDERS } from '@/lib/template-fields'

const ALL = { clients: true, engagements: true }
const NO_ENGAGEMENTS = { clients: true, engagements: false }
const NEITHER = { clients: false, engagements: false }

describe('entityOn', () => {
  it('keeps every entity while both are on', () => {
    expect(['Clients', 'Engagements', 'Documents'].every((e) => entityOn(e, ALL))).toBe(true)
  })
  it('drops only the switched-off entity', () => {
    expect(entityOn('Engagements', NO_ENGAGEMENTS)).toBe(false)
    expect(entityOn('Clients', NO_ENGAGEMENTS)).toBe(true)
    expect(entityOn('Clients', NEITHER)).toBe(false)
    expect(entityOn('Documents', NEITHER)).toBe(true)
  })
})

describe('placeholderOn', () => {
  it('drops the client and engagement placeholders with their switch', () => {
    expect(BUILTIN_PLACEHOLDERS.filter((k) => !placeholderOn(k, NO_ENGAGEMENTS))).toEqual(['engagement_name'])
    const left = BUILTIN_PLACEHOLDERS.filter((k) => placeholderOn(k, NEITHER))
    expect(left.some((k) => k.startsWith('client_') || k.startsWith('engagement_'))).toBe(false)
    expect(left).toContain('our_registered_name')
    expect(left).toContain('reference_number')
  })
})

describe('rateCardOn', () => {
  const standard = { clientId: null, engagementTypeId: null }
  const forClient = { clientId: 'c', engagementTypeId: null }
  const forType = { clientId: null, engagementTypeId: 't' }
  it('always keeps the standard card', () => {
    expect(rateCardOn(standard, NEITHER)).toBe(true)
  })
  it('hides a client card without clients and a typed card without engagements', () => {
    expect(rateCardOn(forClient, NO_ENGAGEMENTS)).toBe(true)
    expect(rateCardOn(forType, NO_ENGAGEMENTS)).toBe(false)
    expect(rateCardOn(forClient, NEITHER)).toBe(false)
  })
})
