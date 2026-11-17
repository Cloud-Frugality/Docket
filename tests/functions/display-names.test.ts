import { describe, expect, it } from 'vitest'
// The REAL server module: the fallback chain behind every audit
// row's actor column and every "uploaded by" cell.
import { resolveDisplayName } from '../../supabase/functions/_shared/display-names.ts'

describe('resolveDisplayName', () => {
  it('prefers the metadata display name', () => {
    expect(resolveDisplayName('jo@x.com', { display_name: 'Jo Soap', full_name: 'Josephine Soap' })).toBe('Jo Soap')
  })

  it('falls back to the full name, then the email local part', () => {
    expect(resolveDisplayName('jo@x.com', { full_name: 'Josephine Soap' })).toBe('Josephine Soap')
    expect(resolveDisplayName('jo.soap@x.com', null)).toBe('jo.soap')
  })

  it('trims and skips blank metadata values', () => {
    expect(resolveDisplayName('jo@x.com', { display_name: '   ' })).toBe('jo')
  })

  it('answers Unknown when there is nothing at all', () => {
    expect(resolveDisplayName('', undefined)).toBe('Unknown')
  })
})
