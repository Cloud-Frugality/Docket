import { describe, expect, it } from 'vitest'
import { categoryOfferError, idList, isOffered } from '../../supabase/functions/_shared/list-links.ts'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('isOffered', () => {
  it('offers to everyone when nothing is listed, else only to the listed', () => {
    expect(isOffered([], A)).toBe(true)
    expect(isOffered([], null)).toBe(true)
    expect(isOffered([A], A)).toBe(true)
    expect(isOffered([A], B)).toBe(false)
    expect(isOffered([A], null)).toBe(false)
  })
})

describe('idList', () => {
  it('takes absent as none, keeps each id once and refuses anything else', () => {
    expect(idList(undefined)).toEqual([])
    expect(idList([A, B, A])).toEqual([A, B])
    expect(idList([A, 'nope'])).toBeNull()
    expect(idList('all')).toBeNull()
  })

  it('gives ids in lower case, one each however they were written', () => {
    const upper = 'AAAAAAAA-1111-4111-8111-111111111111'
    expect(idList([upper, upper.toLowerCase()])).toEqual([upper.toLowerCase()])
  })
})

describe('categoryOfferError', () => {
  const sow = { name: 'SOW', typeIds: [A] }
  it("holds a template to the category's engagement types", () => {
    expect(categoryOfferError(sow, A)).toBeNull()
    expect(categoryOfferError(sow, B)).toContain('engagement type')
  })

  it('lets a template for any type through', () => {
    expect(categoryOfferError(sow, null)).toBeNull()
  })
})
