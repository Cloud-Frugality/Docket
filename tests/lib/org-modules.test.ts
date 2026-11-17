import { describe, expect, it } from 'vitest'
import { entityOn } from '@/lib/org-modules'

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
