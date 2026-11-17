// Loads what approvalRight needs for a set of documents waiting on an
// approval, in a handful of queries however many documents there are.
import type { ServiceClient } from "./service-client.ts";
import type { CallerTeams } from "./permissions.ts";
import { loadOrgLocale } from "./organisation-locale.ts";
import { approvalRight, type ApprovalRight, type ApprovalStep, contentPool, documentValue, type Signer } from "./document-approval.ts";

export interface WaitingDocument {
  id: string;
  team_id: string;
  created_by: string | null;
  currency: string;
  field_values: Record<string, unknown>;
  template_version_id: string;
  step: ApprovalStep;
}

export interface ApprovalStanding {
  right: ApprovalRight;
  /** The document's total, in its own currency. */
  value: number;
}

const signerOf = (p: Record<string, unknown>): Signer => ({
  id: String(p.id),
  status: String(p.status ?? ""),
  can_sign: p.can_sign === true,
  signing_limit: p.signing_limit === null || p.signing_limit === undefined ? null : Number(p.signing_limit),
});

/** The caller's standing on each document's open step, by document id. */
export async function approvalStandings(
  serviceClient: ServiceClient,
  callerId: string,
  caller: CallerTeams,
  docs: readonly WaitingDocument[],
): Promise<Map<string, ApprovalStanding>> {
  const out = new Map<string, ApprovalStanding>();
  if (docs.length === 0) return out;
  const teamIds = [...new Set(docs.map((d) => d.team_id))];
  const versionIds = [...new Set(docs.map((d) => d.template_version_id))];
  const [approvers, admins, people, versions, locale, org] = await Promise.all([
    serviceClient.from("team_approvers").select("team_id, profile_id, profiles(status)").in("team_id", teamIds),
    serviceClient.from("team_members").select("team_id, user_id").eq("role", "team_admin").in("team_id", teamIds),
    serviceClient.from("profiles").select("id, status, can_sign, signing_limit, delegate_id").or(`id.eq.${callerId},delegate_id.eq.${callerId}`),
    serviceClient.from("template_versions").select("id, fields").in("id", versionIds),
    loadOrgLocale(serviceClient),
    serviceClient.from("organisations").select("allow_self_approval").order("created_at").limit(1).maybeSingle(),
  ]);
  // Fails closed: a half-read pool must not fall through to the global admins.
  const failed = approvers.error ?? admins.error ?? people.error ?? versions.error ?? org.error;
  if (failed) throw failed;
  const byTeam = (rows: Record<string, unknown>[] | null, key: string, teamId: string) =>
    (rows ?? []).filter((r) => r.team_id === teamId).map((r) => String(r[key]));
  // A disabled default approver can't approve, so they don't hold the step.
  const liveApprovers = ((approvers.data ?? []) as Record<string, unknown>[])
    .filter((r) => (r.profiles as { status?: unknown } | null)?.status === "active");
  const rows = (people.data ?? []) as Record<string, unknown>[];
  const meRow = rows.find((p) => p.id === callerId);
  const me = meRow ? signerOf(meRow) : null;
  const delegators = rows.filter((p) => p.id !== callerId && p.delegate_id === callerId).map(signerOf);
  const fieldsOf = new Map(((versions.data ?? []) as Record<string, unknown>[]).map((v) => [String(v.id), v.fields]));
  // Where authors may approve their own, nobody is treated as the author.
  const selfApproval = org.data?.allow_self_approval === true;
  for (const doc of docs) {
    const authorId = selfApproval ? null : doc.created_by;
    const fields = (fieldsOf.get(doc.template_version_id) ?? []) as { type: string; key: string; config: Record<string, unknown> }[];
    const value = documentValue(fields, doc.field_values ?? {});
    const right = approvalRight({
      step: doc.step,
      callerId,
      authorId,
      callerIsGlobalAdmin: caller.globalAdmin,
      pool: contentPool(byTeam(liveApprovers, "profile_id", doc.team_id), byTeam(admins.data, "user_id", doc.team_id), authorId),
      me,
      delegators,
      value,
      sameCurrency: doc.currency === locale.defaultCurrency,
    });
    out.set(doc.id, { right, value });
  }
  return out;
}

/** A document's open step and the caller's standing on it; null when nothing is waiting. */
export async function openStep(
  serviceClient: ServiceClient,
  callerId: string,
  caller: CallerTeams,
  documentId: string,
): Promise<{ approvalId: string; step: ApprovalStep; standing: ApprovalStanding } | null> {
  const { data: approval, error } = await serviceClient
    .from("approvals").select("id, step, documents(id, team_id, created_by, currency, field_values, template_version_id, status)")
    .eq("document_id", documentId).eq("decision", "pending").maybeSingle();
  if (error) throw error;
  const doc = approval?.documents as Record<string, unknown> | null;
  if (!approval || !doc || doc.status !== "in_review") return null;
  const step = approval.step as ApprovalStep;
  const standings = await approvalStandings(serviceClient, callerId, caller, [{
    id: String(doc.id),
    team_id: String(doc.team_id),
    created_by: typeof doc.created_by === "string" ? doc.created_by : null,
    currency: String(doc.currency),
    field_values: (doc.field_values ?? {}) as Record<string, unknown>,
    template_version_id: String(doc.template_version_id),
    step,
  }]);
  return { approvalId: String(approval.id), step, standing: standings.get(String(doc.id))! };
}
