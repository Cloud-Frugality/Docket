import { describe, expect, it } from 'vitest'
import { deriveRateCardVersions, expiringRateCards } from '@/lib/rate-cards'
import type { RateCard } from '../../src/types/entities'

const card = (overrides: Partial<RateCard> & { id: string }): RateCard => ({
  effectiveFrom: '2026-01-01',
  effectiveTo: null,
  clientId: null,
  engagementTypeId: null,
  currency: 'ZAR',
  status: 'Active',
  entries: [],
  ...overrides,
})

describe('deriveRateCardVersions', () => {
  it('numbers each scope independently, ordered by effective date', () => {
    const versions = deriveRateCardVersions([
      card({ id: 'std-b', effectiveFrom: '2026-06-01' }),
      card({ id: 'std-a', effectiveFrom: '2026-01-01' }),
      card({ id: 'client-a', clientId: 'c1', effectiveFrom: '2026-03-01' }),
    ])
    expect(versions.get('std-a')).toBe('V1.0')
    expect(versions.get('std-b')).toBe('V1.1')
    expect(versions.get('client-a')).toBe('V1.0')
  })

  // A scope is the PAIR of client and engagement type: a client's
  // managed-service card and their professional-services card are
  // separate lines of succession, so each starts its own numbering.
  it('numbers a client engagement type separately from the same client any-type card', () => {
    const versions = deriveRateCardVersions([
      card({ id: 'any-1', clientId: 'c1', effectiveFrom: '2026-01-01' }),
      card({ id: 'any-2', clientId: 'c1', effectiveFrom: '2026-06-01' }),
      card({ id: 'ms-1', clientId: 'c1', engagementTypeId: 'Managed Services', effectiveFrom: '2026-03-01' }),
      card({ id: 'ms-2', clientId: 'c1', engagementTypeId: 'Managed Services', effectiveFrom: '2026-09-01' }),
    ])
    expect(versions.get('any-1')).toBe('V1.0')
    expect(versions.get('any-2')).toBe('V1.1')
    expect(versions.get('ms-1')).toBe('V1.0')
    expect(versions.get('ms-2')).toBe('V1.1')
  })

  it('does not confuse a client id with an engagement type on the scope key', () => {
    const versions = deriveRateCardVersions([
      card({ id: 'a', clientId: 'c1', engagementTypeId: null, effectiveFrom: '2026-01-01' }),
      card({ id: 'b', clientId: null, engagementTypeId: 'c1', effectiveFrom: '2026-06-01' }),
    ])
    // Two different scopes, so both are the first of their own line.
    expect(versions.get('a')).toBe('V1.0')
    expect(versions.get('b')).toBe('V1.0')
  })

  it('breaks effective-date ties by id, so the numbering is stable', () => {
    const versions = deriveRateCardVersions([
      card({ id: 'b', effectiveFrom: '2026-01-01' }),
      card({ id: 'a', effectiveFrom: '2026-01-01' }),
    ])
    expect(versions.get('a')).toBe('V1.0')
    expect(versions.get('b')).toBe('V1.1')
  })
})

describe('expiringRateCards', () => {
  const today = '2026-08-17'

  it('flags an in-force card ending inside the window with no successor', () => {
    const ending = card({ id: 'x', effectiveFrom: '2026-01-01', effectiveTo: '2026-09-01' })
    const out = expiringRateCards([ending], today)
    expect(out).toHaveLength(1)
    expect(out[0].card.id).toBe('x')
    expect(out[0].daysLeft).toBe(15)
  })

  it('stays quiet when an Active successor exists in the same scope', () => {
    const ending = card({ id: 'x', effectiveTo: '2026-09-01' })
    const successor = card({ id: 'y', effectiveFrom: '2026-09-02' })
    expect(expiringRateCards([ending, successor], today)).toHaveLength(0)
  })

  it('a successor for another engagement type does not cover this one', () => {
    const ending = card({ id: 'x', clientId: 'c1', engagementTypeId: 'Managed Services', effectiveTo: '2026-09-01' })
    const other = card({ id: 'y', clientId: 'c1', engagementTypeId: 'Professional Services', effectiveFrom: '2026-09-02' })
    // Same client, different line of succession: the managed-service rates
    // still run out, and saying otherwise would silence the one warning that
    // catches a scope going unpriced.
    expect(expiringRateCards([ending, other], today)).toHaveLength(1)
  })

  it('a Draft successor does not count: it cannot resolve rates', () => {
    const ending = card({ id: 'x', effectiveTo: '2026-09-01' })
    const draft = card({ id: 'y', effectiveFrom: '2026-09-02', status: 'Draft' })
    expect(expiringRateCards([ending, draft], today)).toHaveLength(1)
  })

  it('ignores open-ended cards, inactive cards and cards not yet in force', () => {
    expect(
      expiringRateCards(
        [
          card({ id: 'open' }),
          card({ id: 'inactive', status: 'Inactive', effectiveTo: '2026-09-01' }),
          card({ id: 'future', effectiveFrom: '2026-10-01', effectiveTo: '2026-11-01' }),
          card({ id: 'far', effectiveTo: '2027-08-01' }),
        ],
        today,
      ),
    ).toHaveLength(0)
  })
})

describe('expiringRateCards succession gap', () => {
  const today = '2026-08-17'
  it('a successor starting weeks later leaves the gap, so it still warns', () => {
    const ending = card({ id: 'x', effectiveTo: '2026-09-01' })
    const late = card({ id: 'y', effectiveFrom: '2026-10-01' })
    expect(expiringRateCards([ending, late], today).map((o) => o.card.id)).toEqual(['x'])
  })
  it('a successor starting the very next day covers it', () => {
    const ending = card({ id: 'x', effectiveTo: '2026-09-01' })
    const next = card({ id: 'y', effectiveFrom: '2026-09-02' })
    expect(expiringRateCards([ending, next], today)).toHaveLength(0)
  })
})
