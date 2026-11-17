import { invokeMutation, invokeQuery } from '@/lib/api/invoke'

const FN = 'preference_administration' as const

/** The caller's saved preferences and the app-wide defaults, key to the
 *  browser's own stored string. */
export function listPreferences() {
  return invokeQuery<{ preferences: Record<string, string>; defaults: Record<string, string> }>(FN, { action: 'list' })
}

export function savePreference(key: string, value: string) {
  return invokeMutation<{ key: string }>(FN, 'set', { key, value })
}

export function removePreference(key: string) {
  return invokeMutation<{ key: string }>(FN, 'remove', { key })
}

/** Delete every preference saved to the caller's account. */
export function clearSavedPreferences() {
  return invokeMutation<{ cleared: boolean }>(FN, 'clear', {})
}

/** Publish dashboard layouts as everyone's default (Features write). */
export function publishDefaultLayouts(entries: { key: string; value: string }[]) {
  return invokeMutation<{ published: number }>(FN, 'set_defaults', { entries })
}
