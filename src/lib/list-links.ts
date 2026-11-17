// Which business units an engagement type is offered to, and which engagement
// types and business units a document category is offered to. Mirrors
// _shared/list-links.ts, pinned by a test.

/** Whether something limited to `limit` is offered to `id`. No limit is
 *  everyone; with one, something with no id at all is left out. */
export function isOffered(limit: readonly string[], id: string | null): boolean {
  return limit.length === 0 || (id !== null && limit.includes(id))
}
