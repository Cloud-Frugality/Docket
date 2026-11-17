/**
 * What this app keeps in your browser, and the switch that controls it.
 *
 * Not a cookie banner: the app sets no cookies and has no third-party scripts
 * or tracking, so a banner would say something untrue. It does write to
 * localStorage, in two kinds:
 *
 *   Essential: the signed-in session and the reload guard. No switch, because
 *   turning it off means signing out, and GDPR and POPIA only ask that
 *   strictly necessary storage is disclosed.
 *
 *   Preferences: theme, card folds, layouts and saved filters. Optional, so
 *   switchable.
 *
 * The switch really works: declining stops the writes here and removes what is
 * already stored. That's why every preference write goes through `prefStorage`
 * instead of touching localStorage directly.
 */

const CONSENT_KEY = 'stencil-storage-consent'

/**
 * The prefixes preference data lives under. Declining clears these, so a key
 * missing from this list would survive a decline. A test fails when a storage
 * key in the source is neither on this list nor named as essential.
 *
 * Prefixes rather than exact keys because some keys are versioned or
 * per-user. Covers sessionStorage too, since a filter is a preference wherever
 * it is kept.
 */
export const PREFERENCE_PREFIXES = [
  'stencil-theme',
  'stencil-clients-',
  'stencil-engagements-',
  // The Documents page's search and filters. This machine only, not synced.
  'stencil-documents-',
  // The Templates page's search and filters. This machine only.
  'stencil-templates-',
  // The team switcher's choice. This machine only, not synced.
  'stencil-current-team',
  // Which account the synced preferences on this machine belong to.
  'stencil-prefs-owner',
]

/** Whether a storage key holds preference data (and so is cleared on decline). */
export function isPreferenceKey(key: string): boolean {
  return key !== CONSENT_KEY && PREFERENCE_PREFIXES.some((p) => key.startsWith(p))
}

export interface StorageConsent {
  /** Whether preference storage is allowed. Essential storage has no flag. */
  preferences: boolean
  /** ISO timestamp of the choice, so the panel can say when it was made. */
  decidedAt: string
}

type Listener = (consent: StorageConsent | null) => void
const listeners = new Set<Listener>()

/** Reading storage can throw, not just return null: a private window, blocked
 *  site data, or a thumbnail capture. An unreadable store counts as no
 *  decision yet. */
function readRaw(): StorageConsent | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StorageConsent>
    if (typeof parsed?.preferences !== 'boolean') return null
    return { preferences: parsed.preferences, decidedAt: parsed.decidedAt ?? '' }
  } catch {
    return null
  }
}

/** The stored choice, or null while nobody has made one. */
export function getConsent(): StorageConsent | null {
  return readRaw()
}

/** Whether the panel still has a question to ask. */
export function consentDecided(): boolean {
  return readRaw() !== null
}

/**
 * Whether preferences may be written right now. Undecided counts as no: a
 * first-run visitor hasn't agreed to anything yet.
 */
export function mayStorePreferences(): boolean {
  return readRaw()?.preferences === true
}

/** Record a choice, act on it, and tell everything that is listening. */
export function setConsent(preferences: boolean): void {
  const next: StorageConsent = { preferences, decidedAt: new Date().toISOString() }
  try {
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify(next))
  } catch {
    // Unwritable store: the choice can't be remembered, but the listeners
    // below still honour it for this session.
  }
  if (!preferences) clearPreferences()
  for (const listener of listeners) listener(next)
}

/**
 * Remove everything under the preference prefixes, from both stores.
 *
 * Collected first and deleted after, because removing during the index walk
 * shifts the keys and skips every other one.
 */
export function clearPreferences(): void {
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const store = pick()
      const doomed: string[] = []
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i)
        if (key && isPreferenceKey(key)) doomed.push(key)
      }
      for (const key of doomed) store.removeItem(key)
    } catch {
      // Nothing to clear in a store that cannot be read.
    }
  }
}

/** Fires whenever the choice changes, so open surfaces can re-read. */
export function subscribeConsent(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Told about every preference write and removal that lands, so the account
 * sync can follow without this module importing the network layer. This file
 * is on the sign-in path, which must stay light.
 */
type WriteListener = (key: string, value: string | null) => void
let writeListener: WriteListener | null = null
export function onPreferenceWrite(listener: WriteListener | null): void {
  writeListener = listener
}

/**
 * Fired once the account sync has written the account's values locally. Hooks
 * that read a preference at mount re-read then, so a page can render at once
 * on what this machine holds instead of waiting for the round trip.
 */
const appliedListeners = new Set<() => void>()
export function subscribePreferencesApplied(listener: () => void): () => void {
  appliedListeners.add(listener)
  return () => appliedListeners.delete(listener)
}
export function notifyPreferencesApplied(): void {
  for (const listener of appliedListeners) listener()
}

/**
 * The one way preference data is read and written, shaped like Storage so a
 * call site just swaps `localStorage` for `prefStorage`. Reads are allowed
 * whatever the consent, since the data is already the reader's own; writes are
 * what consent gates.
 */
export const prefStorage = {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem(key: string, value: string): void {
    if (!mayStorePreferences()) return
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Full or blocked: a preference is not worth throwing over.
      return
    }
    writeListener?.(key, value)
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // As above.
      return
    }
    writeListener?.(key, null)
  },
}
