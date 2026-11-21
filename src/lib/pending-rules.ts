/** An approval rule picked for a client or engagement that is not saved yet. */
export type PendingRule = { categoryId: string; groupId: string }

/**
 * The rules after one category's is set, changed or (with no group) removed.
 * A category has one rule, so setting it again replaces the last.
 */
export function withPendingRule(rules: PendingRule[], categoryId: string, groupId: string | null): PendingRule[] {
  const rest = rules.filter((r) => r.categoryId !== categoryId)
  return groupId ? [...rest, { categoryId, groupId }] : rest
}
