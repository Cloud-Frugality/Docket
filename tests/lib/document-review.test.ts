import { describe, expect, it } from 'vitest'
import { isStale, submitBlockers, wordDiff } from '../../src/lib/document-review'
import type { RevisionRequest, Revision } from '../../src/lib/api/document-review'

const req = (status: RevisionRequest['status']) => ({ status }) as RevisionRequest
const rev = (status: Revision['status']) => ({ status }) as Revision

describe('submitBlockers', () => {
  it('is empty once nothing is waiting or open', () => {
    expect(submitBlockers({ requests: [req('processed'), req('failed')], revisions: [rev('accepted'), rev('rejected')] })).toEqual([])
  })

  it('names waiting instructions and open proposals', () => {
    expect(submitBlockers({ requests: [req('pending'), req('processing')], revisions: [rev('proposed')] })).toEqual([
      '2 instructions have not been processed.',
      '1 proposed change needs accepting or rejecting.',
    ])
  })
})

describe('wordDiff', () => {
  it('marks removed and added words and keeps the rest', () => {
    const parts = wordDiff('The fee is fixed.', 'The fee is variable.')
    expect(parts.filter((p) => p.removed).map((p) => p.value.trim())).toEqual(['fixed'])
    expect(parts.filter((p) => p.added).map((p) => p.value.trim())).toEqual(['variable'])
    expect(parts.filter((p) => !p.added && !p.removed).map((p) => p.value).join('')).toBe('The fee is .')
  })
})

describe('isStale', () => {
  it('is true once the section no longer reads as it did', () => {
    expect(isStale({ originalText: 'a' }, 'a')).toBe(false)
    expect(isStale({ originalText: 'a' }, 'b')).toBe(true)
  })
})
