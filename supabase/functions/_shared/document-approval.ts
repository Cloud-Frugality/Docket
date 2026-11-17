// Who may decide a submitted document's open approval step. Content goes to
// the team's default approvers (its team admins when it has none); value goes
// to someone authorised to approve whose limit covers the document's total.
// A delegate decides in place of the person who named them. Nobody approves
// their own document, unless the organisation allows it (the caller then
// passes no author). Pure, so the tests run this file.

export const APPROVAL_STEPS = ["content", "value"] as const;
export type ApprovalStep = (typeof APPROVAL_STEPS)[number];
export const APPROVAL_DECISIONS = ["approved", "rejected", "changes_requested"] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];
export const MAX_APPROVAL_COMMENT = 2000;

/** What deciding the value step needs to know about a person. */
export interface Signer {
  id: string;
  status: string;
  can_sign: boolean;
  /** In the organisation's currency; null means no limit. */
  signing_limit: number | null;
}

/** The content approvers for a document: the team's default approvers, or
 *  its team admins when there are none. Never the author. */
export function contentPool(defaultApproverIds: readonly string[], teamAdminIds: readonly string[], authorId: string | null): string[] {
  const approvers = defaultApproverIds.filter((id) => id !== authorId);
  return approvers.length ? approvers : teamAdminIds.filter((id) => id !== authorId);
}

interface TableField {
  type: string;
  key: string;
  config: Record<string, unknown>;
}

/** A document's value: every totalled money column of its tables, added up. */
export function documentValue(fields: readonly TableField[], values: Readonly<Record<string, unknown>>): number {
  let total = 0;
  for (const field of fields) {
    if (field.type !== "table") continue;
    const columns = (Array.isArray(field.config.columns) ? field.config.columns : []) as { key: string; type: string }[];
    const totalled = (Array.isArray(field.config.show_totals) ? field.config.show_totals : []) as string[];
    const rows = (Array.isArray(values[field.key]) ? values[field.key] : []) as Record<string, unknown>[];
    for (const column of columns) {
      if (column.type !== "currency" || !totalled.includes(column.key)) continue;
      for (const row of rows) total += Number(row[column.key]) || 0;
    }
  }
  return Math.round(total * 100) / 100;
}

/** Whether a person may sign off this value. A limit only reads in the
 *  organisation's currency, so a document in another one needs no limit. */
export function coversValue(person: Signer, value: number, sameCurrency: boolean): boolean {
  if (person.status !== "active" || !person.can_sign) return false;
  if (person.signing_limit === null) return true;
  return sameCurrency && person.signing_limit >= value;
}

export type ApprovalRight = { ok: true; actingFor: string | null } | { ok: false; reason: string };

/**
 * Whether the caller may decide the open step, and for whom. `delegators` are
 * the people who named the caller as their delegate.
 */
export function approvalRight(input: {
  step: ApprovalStep;
  callerId: string;
  authorId: string | null;
  callerIsGlobalAdmin: boolean;
  pool: readonly string[];
  me: Signer | null;
  delegators: readonly Signer[];
  value: number;
  sameCurrency: boolean;
}): ApprovalRight {
  const { step, callerId, authorId, me, value, sameCurrency } = input;
  if (callerId === authorId) return { ok: false, reason: "You can't approve your own document." };
  if (!me || me.status !== "active") return { ok: false, reason: "Only an active user can approve." };
  // Standing in for someone who wrote it would be approving your own work by proxy.
  const delegators = input.delegators.filter((d) => d.id !== authorId);
  if (step === "content") {
    if (input.pool.includes(callerId)) return { ok: true, actingFor: null };
    const standIn = delegators.find((d) => input.pool.includes(d.id));
    if (standIn) return { ok: true, actingFor: standIn.id };
    // A team with no one else to ask falls to the global admins.
    if (input.pool.length === 0 && input.callerIsGlobalAdmin) return { ok: true, actingFor: null };
    return { ok: false, reason: "Only the team's approvers can approve the content." };
  }
  if (coversValue(me, value, sameCurrency)) return { ok: true, actingFor: null };
  const standIn = delegators.find((d) => coversValue(d, value, sameCurrency));
  if (standIn) return { ok: true, actingFor: standIn.id };
  if (me.can_sign) {
    return { ok: false, reason: sameCurrency ? "This document's total is above your approval limit." : "Only someone with no approval limit can sign off a document in another currency." };
  }
  return { ok: false, reason: "Only someone authorised to approve can sign off the value." };
}
