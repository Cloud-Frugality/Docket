// Which preferences follow the user to another machine. The server keeps the
// same lists in _shared/vocabularies.ts, and a test fails if they drift.

/** Every PREFERENCE_PREFIXES family except the theme (per machine, one click
 *  away) and the Documents page's filters (kept on this machine). */
export const SYNCED_PREFERENCE_PREFIXES = [
  'stencil-clients-',
  'stencil-engagements-',
] as const

/** The dashboard layout keys an administrator can publish as the default.
 *  None yet, as there is no dashboard. */
export const DASHBOARD_LAYOUT_PREFIXES: readonly string[] = []

export const isSyncedPreference = (key: string) => SYNCED_PREFERENCE_PREFIXES.some((p) => key.startsWith(p))
export const isDashboardLayout = (key: string) => DASHBOARD_LAYOUT_PREFIXES.some((p) => key.startsWith(p))
