import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_LINK_PENDING_KEY, authLinkPending, authLinkType } from '../../src/lib/auth-link'

// Under node there is no window, so the module captured an empty hash at load
// and the only source of a pending link is the session key.
function fakeSessionStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  }
}

describe('authLinkType / authLinkPending', () => {
  beforeEach(() => vi.stubGlobal('sessionStorage', fakeSessionStorage()))
  afterEach(() => vi.unstubAllGlobals())

  it('is a plain sign-in with nothing recorded', () => {
    expect(authLinkType()).toBeNull()
    expect(authLinkPending()).toBe(false)
  })

  it('reports the recorded link type while it is pending, and nothing once cleared', () => {
    sessionStorage.setItem(AUTH_LINK_PENDING_KEY, 'recovery')
    expect(authLinkType()).toBe('recovery')
    expect(authLinkPending()).toBe(true)

    sessionStorage.setItem(AUTH_LINK_PENDING_KEY, 'invite')
    expect(authLinkType()).toBe('invite')

    sessionStorage.removeItem(AUTH_LINK_PENDING_KEY)
    expect(authLinkType()).toBeNull()
    expect(authLinkPending()).toBe(false)
  })

  it('treats an unknown stored value as no link', () => {
    sessionStorage.setItem(AUTH_LINK_PENDING_KEY, 'garbage')
    expect(authLinkType()).toBeNull()
  })

  it('answers null rather than throwing when session storage is unavailable', () => {
    vi.stubGlobal('sessionStorage', undefined)
    expect(authLinkType()).toBeNull()
  })
})
