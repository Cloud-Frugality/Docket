import { describe, expect, it } from 'vitest'
import { categoryOfferError, idList, isOffered } from '../../supabase/functions/_shared/list-links.ts'
import * as client from '../../src/lib/list-links'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('isOffered', () => {
  it('offers to everyone when nothing is listed, else only to the listed', () => {
    for (const offered of [isOffered, client.isOffered]) {
      expect(offered([], A)).toBe(true)
      expect(offered([], null)).toBe(true)
      expect(offered([A], A)).toBe(true)
      expect(offered([A], B)).toBe(false)
      expect(offered([A], null)).toBe(false)
    }
  })
})

describe('idList', () => {
  it('takes absent as none, keeps each id once and refuses anything else', () => {
    expect(idList(undefined)).toEqual([])
    expect(idList([A, B, A])).toEqual([A, B])
    expect(idList([A, 'nope'])).toBeNull()
    expect(idList('all')).toBeNull()
  })
})

describe('categoryOfferError', () => {
  const sow = { name: 'SOW', typeIds: [A], unitIds: [B] }
  it('holds a template to the category\'s engagement types and business units', () => {
    expect(categoryOfferError(sow, A, B, true)).toBeNull()
    expect(categoryOfferError(sow, B, B, true)).toContain('engagement type')
    expect(categoryOfferError(sow, A, A, true)).toContain('business unit')
    expect(categoryOfferError(sow, A, null, true)).toContain('business unit')
  })

  it('lets a template for any type through, and an organisation template skip the business unit', () => {
    expect(categoryOfferError(sow, null, B, true)).toBeNull()
    expect(categoryOfferError(sow, A, null, false)).toBeNull()
  })
})
