// What every group of the assistant's tools uses: who is asking, reading a handler's answer, the audit lines, and shared runs.

import type { ServiceClient } from "../_shared/service-client.ts";
import { callerTeams, LEVEL_OWN, requirePermission } from "../_shared/permissions.ts";
import { RATE_LIMIT_RESPONSE } from "../_shared/rate-limit.ts";
import { loadReach, placeFor } from "../_shared/document-access-load.ts";
import { ENTITY, type MutationContext } from "../_shared/document-actions.ts";
import { writeAudit } from "../_shared/audit.ts";
import type { AssistantAbility } from "../_shared/assistants.ts";
import type { RecordContext } from "../_shared/record-documents.ts";
import { readableEmails, type Person } from "../_shared/mcp-tool-rules.ts";
import { errorResult, textResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import type { Reader } from "../document_administration/reading.ts";
import { MUTATIONS as CLIENT_MUTATIONS } from "../client_administration/actions.ts";
import { MUTATIONS as ENGAGEMENT_MUTATIONS, ownEngagementRefusal } from "../engagement_administration/actions.ts";

export type Row = Record<string, unknown>;
export type Place = "client" | "engagement";

/** Who is asking: the person, and the app asking for them. */
export interface ToolContext {
  request: Request;
  serviceClient: ServiceClient;
  callerId: string;
  clientId: string;
  clientName: string;
  /** What this app may do for the person (the organisation's list for its service and their own), for the arguments that need another ability. */
  abilities: readonly AssistantAbility[];
}

export const json = (value: unknown) => textResult(JSON.stringify(value));
export const TOO_MANY = errorResult(RATE_LIMIT_RESPONSE.error);

/**
 * A handler's answer: its body, or the tool error carrying its message. A handler's own failure says only that
 * something went wrong, so it is told with what was being done.
 */
export async function read(response: Response, doing = "do that"): Promise<Row | ToolResult> {
  const body = await response.json().catch(() => ({})) as Row;
  if (response.ok) return body;
  if (response.status >= 500 || typeof body.error !== "string") return errorResult(`Docket couldn't ${doing} just now. Try again in a minute.`);
  return errorResult(body.error);
}
export const isResult = (value: unknown): value is ToolResult => !!value && typeof value === "object" && "content" in value;
export const textOf = (result: ToolResult) => result.content.map((c) => (c.type === "text" ? c.text : "")).join(" ");

/** A line in the audit log saying the app searched for the person. */
export function searched(ctx: ToolContext, detail: string) {
  return writeAudit(ctx.serviceClient, { actor: ctx.callerId, action: "assistant_searched", kind: "assistant", targetId: ctx.clientId, targetName: ctx.clientName, detail });
}

/** A line in the audit log, on the thing changed, saying the app changed it for the person. */
export function changed(ctx: ToolContext, kind: string, targetId: string, targetName: string, what: string) {
  return writeAudit(ctx.serviceClient, {
    actor: ctx.callerId,
    action: "assistant_changed",
    kind,
    targetId,
    targetName,
    detail: `By the assistant "${ctx.clientName || "Unknown app"}": ${what}`,
  });
}

/** A POST to a handler, as the app would send it. */
export const posted = (ctx: ToolContext) => new Request(ctx.request.url, { method: "POST", headers: ctx.request.headers });

/** The person as the Documents page reads for them, or the refusal. */
export async function documentReader(ctx: ToolContext): Promise<{ reader: Reader; level: number } | ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, ENTITY, "read");
  if (!perm.ok) return errorResult(perm.error);
  const reach = await loadReach(ctx.serviceClient, ctx.callerId);
  return { reader: { serviceClient: ctx.serviceClient, callerId: ctx.callerId, own: perm.level === LEVEL_OWN, uploader: null, reach, teamId: null }, level: perm.level };
}

// ---------------------------------------------------------------- places

/** A client's or an engagement's handlers run as their function runs them: its access role first, at its level. */
export async function recordRun(ctx: ToolContext, kind: Place, action: string, payload: Row, doing: string): Promise<Row | ToolResult> {
  const mutation = (kind === "client" ? CLIENT_MUTATIONS : ENGAGEMENT_MUTATIONS)[action];
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, kind === "client" ? "Clients" : "Engagements", mutation.permission);
  if (!perm.ok) return errorResult(perm.error);
  const record: RecordContext = {
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    teams: await callerTeams(ctx.serviceClient, ctx.callerId),
    ownOnly: perm.level === LEVEL_OWN,
  };
  if (kind === "engagement" && typeof payload.engagementId === "string") {
    const denied = await ownEngagementRefusal(record, ctx.request, payload.engagementId);
    if (denied) return read(denied, doing);
  }
  return read(await mutation.run(record, posted(ctx), { ...payload, action }), doing);
}

/** A Documents change run as document_administration runs it: Documents read is the floor. */
export async function documentRun(ctx: ToolContext, run: (m: MutationContext) => Promise<Response>, payload: Row, doing: string): Promise<Row | ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, ENTITY, "read");
  if (!perm.ok) return errorResult(perm.error);
  const m: MutationContext = {
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    request: posted(ctx),
    payload,
    caller: await callerTeams(ctx.serviceClient, ctx.callerId),
    readLevel: perm.level,
  };
  return read(await run(m), doing);
}

/** The client or engagement a folder the person sees is on. */
export async function folderHome(ctx: ToolContext, folderId: string): Promise<{ record: Place; recordId: string; teamId: string } | ToolResult> {
  const place = await placeFor(ctx.serviceClient, ctx.callerId, "folder", folderId);
  if (!place?.seen) return errorResult("Folder not found. Use list_folders to find a folder the person can see.");
  const { data, error } = await ctx.serviceClient.from("document_folders").select("client_id, engagement_id").eq("id", folderId).maybeSingle();
  if (error) throw error;
  if (!data) return errorResult("Folder not found. Use list_folders to find a folder the person can see.");
  return typeof data.engagement_id === "string"
    ? { record: "engagement", recordId: data.engagement_id, teamId: place.teamId }
    : { record: "client", recordId: String(data.client_id), teamId: place.teamId };
}

/**
 * The team a new client or board goes in when none was named: the person's one team, or else the refusal that
 * names their teams to choose from.
 */
export async function onlyTeam(ctx: ToolContext): Promise<string | ToolResult> {
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  if (teams.teamIds.length === 1) return teams.teamIds[0];
  let query = ctx.serviceClient.from("teams").select("id, name").eq("is_active", true).order("name").limit(30);
  if (!teams.globalAdmin) query = query.in("id", [...teams.teamIds]);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return errorResult("The person is in no active team, so nothing can be added to one.");
  return errorResult(`Give teamId. The person can choose from: ${rows.map((t) => `"${t.name}" (${t.id})`).join(", ")}.`);
}

/**
 * Whose emails the caller may read among these ids: everyone's for a global admin, else those who share a team
 * with them (and their own), as the Users and Teams page shows them.
 */
async function emailsShown(ctx: ToolContext, ids: readonly string[]): Promise<ReadonlySet<string> | "all"> {
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  if (teams.globalAdmin) return "all";
  const shown = new Set<string>([ctx.callerId]);
  if (teams.teamIds.length && ids.length) {
    const { data, error } = await ctx.serviceClient.from("team_members").select("user_id").in("team_id", teams.teamIds).in("user_id", [...ids]);
    if (error) throw error;
    for (const m of (data ?? []) as Row[]) shown.add(String(m.user_id));
  }
  return shown;
}

/**
 * People with their emails, by id, for naming them by email: only the emails the caller may read, the rest left
 * empty, so a guessed address of someone they can't see is never confirmed (it is just not one of them).
 */
export async function withEmails(ctx: ToolContext, people: { id: string; name: string }[]): Promise<Person[]> {
  if (people.length === 0) return [];
  const ids = people.map((p) => p.id);
  const { data, error } = await ctx.serviceClient.from("profiles").select("id, email").in("id", ids);
  if (error) throw error;
  const emails = new Map(((data ?? []) as Row[]).map((p) => [String(p.id), String(p.email ?? "")]));
  return readableEmails(people.map((p) => ({ ...p, email: emails.get(p.id) ?? "" })), await emailsShown(ctx, ids));
}
