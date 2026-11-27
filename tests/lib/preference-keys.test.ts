import { describe, expect, it } from 'vitest'
import { isSyncedPreference, SYNCED_PREFERENCE_PREFIXES } from '../../src/lib/preference-keys'
import { isPreferenceKey } from '../../src/lib/storage-consent'

// What follows the user between machines.

describe('synced preferences', () => {
  it('only syncs keys that are preferences, so declining clears them', () => {
    for (const prefix of SYNCED_PREFERENCE_PREFIXES) expect(isPreferenceKey(`${prefix}x`)).toBe(true)
  })

  it('keeps the theme and the Documents filters on the machine', () => {
    expect(isSyncedPreference('stencil-theme')).toBe(false)
    expect(isSyncedPreference('stencil-documents-filters')).toBe(false)
  })
})
