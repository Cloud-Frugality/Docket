import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearPreferences, isPreferenceKey, prefStorage, setConsent } from '@/lib/storage-consent'

/** Minimal Storage, enough for the consent module. */
function fakeStore(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  }
}

/**
 * Strings that look like keys but are not preference storage: the essential
 * keys (session, consent, reload guard, sign-in flow) and the ?diag=1
 * instrument. Anything else that starts `stencil-` or `timesheet-` must be
 * cleared by a decline.
 */
const NOT_PREFERENCES = new Set([
  'stencil-storage-consent',
  'stencil-chunk-reloaded-at',
  'stencil-password-setup-done',
  'stencil-auth-link-pending',
  'stencil-diag',
])

// Every app source file as text, the way the rest of the suite avoids Node APIs.
const SOURCES = import.meta.glob<string>('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

describe('storage consent (BUG-02)', () => {
  beforeEach(() => {
    ;(globalThis as { window?: unknown }).window = { localStorage: fakeStore(), sessionStorage: fakeStore() }
  })
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('every stencil-/timesheet- literal in src is a preference key or named as not one', () => {
    const found = new Set<string>()
    for (const [file, text] of Object.entries(SOURCES)) {
      if (file.endsWith('lib/storage-consent.ts')) continue
      for (const m of text.matchAll(/['"`]((?:stencil|timesheet)-[a-z0-9:-]*)/g)) found.add(m[1])
    }
    const stray = [...found].filter((key) => !NOT_PREFERENCES.has(key) && !isPreferenceKey(key))
    expect(stray).toEqual([])
    // The scan really is finding the keys, not passing on an empty set.
    expect(found.has('stencil-current-team')).toBe(true)
    expect(found.has('stencil-documents-search')).toBe(true)
  })

  it('declining clears preference keys from both stores and leaves essential ones', () => {
    const { localStorage, sessionStorage } = (globalThis as unknown as { window: Window }).window
    for (const key of ['stencil-theme', 'stencil-current-team', 'stencil-engagements-all-folds', 'stencil-documents-filters']) {
      localStorage.setItem(key, '1')
    }
    localStorage.setItem('sb-ocesnkhpmoczwrodgwqe-auth-token', 'session')
    sessionStorage.setItem('stencil-clients-search', '"acme"')
    sessionStorage.setItem('stencil-chunk-reloaded-at', '1')

    setConsent(false)

    expect(localStorage.length).toBe(2) // the session and the recorded choice
    expect(localStorage.getItem('sb-ocesnkhpmoczwrodgwqe-auth-token')).toBe('session')
    expect(localStorage.getItem('stencil-storage-consent')).not.toBeNull()
    expect(sessionStorage.getItem('stencil-clients-search')).toBeNull()
    expect(sessionStorage.getItem('stencil-chunk-reloaded-at')).toBe('1')
  })

  it('undecided and declined both refuse preference writes', () => {
    prefStorage.setItem('stencil-theme', 'dark')
    expect(prefStorage.getItem('stencil-theme')).toBeNull()
    setConsent(true)
    prefStorage.setItem('stencil-theme', 'dark')
    expect(prefStorage.getItem('stencil-theme')).toBe('dark')
    setConsent(false)
    clearPreferences()
    prefStorage.setItem('stencil-theme', 'light')
    expect(prefStorage.getItem('stencil-theme')).toBeNull()
  })
})
