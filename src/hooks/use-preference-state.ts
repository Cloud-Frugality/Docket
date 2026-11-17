import { useEffect, useState } from 'react'
import { prefStorage, subscribePreferencesApplied } from '@/lib/storage-consent'

/**
 * useState remembered through prefStorage, so it honours the Preferences
 * consent switch. `initial` is used when nothing is stored, storage is blocked
 * or preferences are declined; the state still works, it just isn't kept.
 */
export function usePreferenceState<T>(key: string, initial: T) {
  const read = () => {
    try {
      const raw = prefStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  }
  const [value, setValue] = useState<T>(read)

  useEffect(() => {
    try {
      const next = JSON.stringify(value)
      // Only write a real change, or every mount would sync the value it just
      // read back to the account.
      if (prefStorage.getItem(key) !== next) prefStorage.setItem(key, next)
    } catch {
      // Storage full or blocked: the state just won't be kept.
    }
  }, [key, value])

  // The account's saved copy can arrive after mount.
  useEffect(() => subscribePreferencesApplied(() => setValue(read())), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  return [value, setValue] as const
}
