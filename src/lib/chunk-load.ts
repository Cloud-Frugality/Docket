/**
 * Whether a failure is a page chunk that would not load.
 *
 * This is what a rebuilt app looks like to a tab that is still open: every
 * chunk filename carries a content hash, so a deploy renames all of them and
 * the names this document knows stop existing. The import then rejects with a
 * browser-specific message, which is all there is to match on.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return (
    // Chromium and Firefox
    /dynamically imported module/i.test(message) ||
    // Safari
    /Importing a module script failed/i.test(message) ||
    // Vite's dev server, when an optimized dependency has been rewritten
    /Outdated Optimize Dep/i.test(message)
  )
}
