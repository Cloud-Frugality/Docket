import { describe, expect, it } from 'vitest'
import { isDashboardLayout, isSyncedPreference, SYNCED_PREFERENCE_PREFIXES } from '../../src/lib/preference-keys'
import { isPreferenceKey } from '../../src/lib/storage-consent'

// What follows the user between machines.

// Read the way the consent test reads them: Vite's glob, no Node types needed.
const SOURCES = import.meta.glob<string>('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

describe('synced preferences', () => {
  it('only syncs keys that are preferences, so declining clears them', () => {
    for (const prefix of SYNCED_PREFERENCE_PREFIXES) expect(isPreferenceKey(`${prefix}x`)).toBe(true)
  })

  it('keeps the theme and the Documents filters on the machine', () => {
    expect(isSyncedPreference('stencil-theme')).toBe(false)
    expect(isSyncedPreference('stencil-documents-filters')).toBe(false)
  })

  // None yet; any that exists must travel.
  it('syncs every dashboard layout, and lets each be published as the default', () => {
    const keys = Object.values(SOURCES).flatMap((text) =>
      [...text.matchAll(/const LAYOUT_KEY = '([^']+)'/g)].map((m) => m[1]),
    )
    for (const key of keys) {
      expect(isSyncedPreference(key), key).toBe(true)
      expect(isDashboardLayout(key), key).toBe(true)
    }
  })
})
