import { describe, expect, it } from 'vitest'
// The REAL server module, not a pinned copy: _shared/vocabularies.ts has no
// imports of its own, so the edge functions and this suite hold the same list.
import {
  INDUSTRIES,
  inVocabulary,
  vocabularyError,
} from '../../supabase/functions/_shared/vocabularies.ts'

describe('inVocabulary', () => {
  it('accepts an exact value, trimmed', () => {
    expect(inVocabulary('Banking', INDUSTRIES)).toBe(true)
    expect(inVocabulary('  Banking  ', INDUSTRIES)).toBe(true)
  })

  it('rejects wrong casing, near misses and non-strings', () => {
    // The browser canonicalises casing before sending; the server does not guess.
    expect(inVocabulary('banking', INDUSTRIES)).toBe(false)
    expect(inVocabulary('Financial Services', INDUSTRIES)).toBe(false)
    expect(inVocabulary('', INDUSTRIES)).toBe(false)
    expect(inVocabulary(null, INDUSTRIES)).toBe(false)
    expect(inVocabulary(42, INDUSTRIES)).toBe(false)
  })
})

describe('vocabularyError', () => {
  it('names the offending value and the accepted set', () => {
    const message = vocabularyError('Industry', 'Financial Services', INDUSTRIES)
    expect(message).toContain('"Financial Services"')
    expect(message).toContain('Banking')
  })

  it('describes a blank without printing empty quotes', () => {
    expect(vocabularyError('Industry', '   ', INDUSTRIES)).toContain('An empty value')
  })
})
