import { clearSavedPreferences, listPreferences, publishDefaultLayouts, removePreference, savePreference } from '@/lib/api/preferences'
import { isDashboardLayout, isSyncedPreference } from '@/lib/preference-keys'
import {
  mayStorePreferences,
  notifyPreferencesApplied,
  onPreferenceWrite,
  prefStorage,
  subscribeConsent,
} from '@/lib/storage-consent'

/**
 * View preferences follow the user, not the browser. localStorage stays the
 * copy every hook reads; this keeps it in step with the account:
 *
 *  - start(): after sign-in, fetch the account's preferences and the app-wide
 *    defaults once and write them into the local copy. An administrator's
 *    default layout fills in where the person has none of their own.
 *  - each write of a synced key goes back to the account a second after the
 *    last change, since a layout drag emits a burst.
 *  - declining Preferences deletes the account copy too, so it means it
 *    everywhere.
 *
 * Several people can share one browser, so the local copy records whose it is
 * (OWNER_KEY). Someone else's layouts are cleared rather than uploaded; with no
 * owner recorded, the local copy counts as the signed-in person's.
 *
 * Network failures are swallowed: the app keeps working on the local copy.
 */

const OWNER_KEY = 'stencil-prefs-owner'
const PUSH_DELAY_MS = 1000

let syncingFor: string | null = null
// True while start() writes the account's values in, so those writes are not
// echoed straight back.
let applying = false
// What the account holds, as far as this tab knows. A write that matches it
// isn't sent, and nothing is sent before it has been read, so a stale local
// value can't overwrite what the person set on another machine.
let account: Map<string, string> | null = null
const pending = new Map<string, ReturnType<typeof setTimeout>>()

function localSyncedKeys(): string[] {
  const keys: string[] = []
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key && isSyncedPreference(key)) keys.push(key)
    }
  } catch {
    // Unreadable storage: nothing local to reconcile.
  }
  return keys
}

function push(key: string, value: string | null) {
  if (!syncingFor || applying || !account || !isSyncedPreference(key)) return
  if ((account.get(key) ?? null) === value) return
  const existing = pending.get(key)
  if (existing) clearTimeout(existing)
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key)
      const call = value === null ? removePreference(key) : savePreference(key, value)
      call
        .then(() => {
          if (value === null) account?.delete(key)
          else account?.set(key, value)
        })
        .catch(() => {
          // The local copy still holds it; the next change will try again.
        })
    }, PUSH_DELAY_MS),
  )
}

/** Fetch the account's preferences into the local copy and begin syncing. */
export async function startPreferenceSync(userId: string): Promise<void> {
  if (syncingFor === userId) return
  syncingFor = userId
  account = null
  onPreferenceWrite(push)
  if (!mayStorePreferences()) return
  let fetched: Awaited<ReturnType<typeof listPreferences>>
  try {
    fetched = await listPreferences()
  } catch {
    return
  }
  if (syncingFor !== userId) return

  const owner = prefStorage.getItem(OWNER_KEY)
  const local = localSyncedKeys()
  const known = new Map(Object.entries(fetched.preferences))
  applying = true
  try {
    if (owner && owner !== userId) {
      // Another person's layouts on a shared machine: not this person's to keep.
      for (const key of local) prefStorage.removeItem(key)
    } else {
      // Ours, or no owner yet: anything only on this machine goes up.
      for (const key of local) {
        const value = prefStorage.getItem(key)
        if (value !== null && !known.has(key)) {
          known.set(key, value)
          savePreference(key, value).catch(() => {})
        }
      }
    }
    for (const [key, value] of Object.entries(fetched.preferences)) {
      if (isSyncedPreference(key)) prefStorage.setItem(key, value)
    }
    for (const [key, value] of Object.entries(fetched.defaults)) {
      if (!known.has(key) && prefStorage.getItem(key) === null) prefStorage.setItem(key, value)
    }
    prefStorage.setItem(OWNER_KEY, userId)
  } finally {
    applying = false
  }
  account = known
  notifyPreferencesApplied()
}

/**
 * Publish this person's own dashboard layouts as everyone's default. Returns
 * how many were published; zero means there was nothing on this machine to send.
 */
export async function publishLayoutsAsDefault(): Promise<number> {
  const entries = localSyncedKeys()
    .filter(isDashboardLayout)
    .map((key) => ({ key, value: prefStorage.getItem(key) ?? '' }))
    .filter((entry) => entry.value !== '')
  if (entries.length === 0) return 0
  const { published } = await publishDefaultLayouts(entries)
  return published
}

/** Signed out: stop sending, and drop anything not yet sent. */
export function stopPreferenceSync(): void {
  syncingFor = null
  account = null
  onPreferenceWrite(null)
  for (const timer of pending.values()) clearTimeout(timer)
  pending.clear()
}

// Declining Preferences clears the local copy (storage-consent does that) and,
// here, the account's copy. Allowing them again starts from the account.
subscribeConsent((consent) => {
  const user = syncingFor
  if (!user) return
  if (consent && !consent.preferences) {
    for (const timer of pending.values()) clearTimeout(timer)
    pending.clear()
    account = null
    clearSavedPreferences().catch(() => {})
  } else if (consent?.preferences) {
    syncingFor = null
    void startPreferenceSync(user)
  }
})
