// The places.* tools: teams, clients, engagements and folders, listed, made and changed through their own functions.

import { callerTeams, LEVEL_OWN, requirePermission } from "../_shared/permissions.ts";
import { clientsFor, engagementsFor, placeFor } from "../_shared/document-access-load.ts";
import { likeExact } from "../_shared/validation.ts";
import { loadFormFields } from "../_shared/form-field-sets.ts";
import { effectiveFields, STANDARD_FIELDS, standardColumns, standardFromRow, standardOn } from "../_shared/form-fields.ts";
import type { ToolArgs } from "../_shared/mcp-tool-args.ts";
import { answersByKey, pickByName, requiredAnswersRefusal, requiredFieldsRefusal } from "../_shared/mcp-tool-rules.ts";
import { errorResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import { handleFolders } from "../document_administration/lists.ts";
import { handleCreateFolder } from "../document_administration/folders.ts";
import {
  type Row, type Place, type ToolContext, json, read, isResult, textOf, changed, documentReader, recordRun, documentRun, folderHome, onlyTeam,
} from "./context.ts";

// ---------------------------------------------------------------- places

export async function listTeams(ctx: ToolContext): Promise<ToolResult> {
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  if (teams.teamIds.length === 0) return json({ teams: [], globalAdmin: teams.globalAdmin });
  const { data, error } = await ctx.serviceClient.from("teams").select("id, name, is_active").in("id", [...teams.teamIds]).order("name");
  if (error) throw error;
  return json({
    teams: ((data ?? []) as Row[]).map((t) => ({
      teamId: t.id, name: t.name, role: teams.adminTeamIds.includes(String(t.id)) ? "admin" : "member", active: t.is_active !== false,
    })),
    // A global admin may add to every team, not only these.
    globalAdmin: teams.globalAdmin,
  });
}

export async function listEngagementTypes(ctx: ToolContext): Promise<ToolResult> {
  const { data, error } = await ctx.serviceClient.from("engagement_types").select("name").eq("is_active", true).order("name").limit(500);
  if (error) throw error;
  return json(((data ?? []) as Row[]).map((t) => t.name));
}

export async function listClients(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, "Clients", "read");
  if (!perm.ok) return errorResult(perm.error);
  let query = clientsFor(ctx.serviceClient, ctx.callerId, "id, code, name, team_id, teams(name)").is("archived_at", null);
  // Own on Clients is the clients they made.
  if (perm.level === LEVEL_OWN) query = query.eq("created_by", ctx.callerId);
  if (args.words) query = query.ilike("name", `%${likeExact(String(args.words))}%`);
  const { data, error } = await query.order("name").order("id").limit(200);
  if (error) throw error;
  return json(((data ?? []) as Row[]).map((c) => ({ clientId: c.id, code: c.code, name: c.name, teamId: c.team_id, team: (c.teams as Row | null)?.name ?? null })));
}

export async function listEngagements(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, "Engagements", "read");
  if (!perm.ok) return errorResult(perm.error);
  // Own on Engagements is the ones a team of theirs owns.
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  if (perm.level === LEVEL_OWN && teams.teamIds.length === 0) return json({ engagements: [], nextOffset: null });
  let query = engagementsFor(ctx.serviceClient, ctx.callerId, "id, code, name, status, start_date, end_date, client_id, clients(name), engagement_types(name)")
    .is("archived_at", null);
  if (args.clientId) query = query.eq("client_id", String(args.clientId));
  if (perm.level === LEVEL_OWN) query = query.in("team_id", [...teams.teamIds]);
  const offset = Number(args.offset ?? 0);
  const limit = Number(args.limit ?? 100);
  // One more than asked, to know whether there is another page.
  const { data, error } = await query.order("name").order("id").range(offset, offset + limit);
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  return json({
    engagements: rows.slice(0, limit).map((e) => ({
      engagementId: e.id, code: e.code, name: e.name, clientId: e.client_id, client: (e.clients as Row | null)?.name ?? null, status: e.status,
      type: (e.engagement_types as Row | null)?.name ?? null, startDate: e.start_date ?? null, endDate: e.end_date ?? null,
    })),
    nextOffset: rows.length > limit ? offset + limit : null,
  });
}

export async function listFolders(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const docs = await documentReader(ctx);
  if (isResult(docs)) return docs;
  const params = args.clientId
    ? new URLSearchParams({ record: "client", recordId: String(args.clientId) })
    : new URLSearchParams({ record: "engagement", recordId: String(args.engagementId) });
  const body = await read(await handleFolders(docs.reader, ctx.request, params), "list the folders");
  if (isResult(body)) return body;
  return json(((body.folders ?? []) as Row[]).map((f) => ({ folderId: f.id, parentId: f.parentId, name: f.name, files: f.files })));
}

/**
 * When a handler refused because a form's field needs an answer: the refusal naming every required field on the
 * form, as an assistant fills in none of them on a create. On a change, `answered` is what the record would
 * hold, and the refusal names the required fields still without an answer. Any other refusal is given as it came.
 */
async function requiredRefusal(
  ctx: ToolContext,
  refused: ToolResult,
  kind: "client" | "engagement" | "folder",
  teamId: string | null,
  answered?: { standard: Record<string, string>; custom: Record<string, string> },
): Promise<ToolResult> {
  if (!/ is required\.$/.test(textOf(refused))) return refused;
  try {
    const form = await loadFormFields(ctx.serviceClient, kind, teamId);
    const standard = STANDARD_FIELDS.filter((f) => form.required.includes(f.id) && (!answered || !answered.standard[f.id]));
    const extra = effectiveFields(form.organisation, form.team).filter((f) => f.required && (!answered || !answered.custom[f.key]));
    const labels = [...standard.map((f) => f.label), ...extra.map((f) => f.label)];
    const message = answered ? requiredAnswersRefusal(kind, labels) : requiredFieldsRefusal(kind, labels);
    return message ? errorResult(message) : refused;
  } catch (error) {
    console.error("mcp required fields:", error instanceof Error ? error.message : error);
    return refused;
  }
}

export async function createFolder(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  let record: Place;
  let recordId: string;
  let teamId: string | null = null;
  if (args.parentFolderId) {
    const home = await folderHome(ctx, String(args.parentFolderId));
    if (isResult(home)) return home;
    if ((args.clientId && args.clientId !== home.recordId) || (args.engagementId && args.engagementId !== home.recordId)) {
      return errorResult("That parent folder is on another client or engagement. Give only parentFolderId.");
    }
    ({ record, recordId, teamId } = home);
  } else {
    record = args.clientId ? "client" : "engagement";
    recordId = String(args.clientId ?? args.engagementId);
    teamId = (await placeFor(ctx.serviceClient, ctx.callerId, record, recordId))?.teamId ?? null;
  }
  const body = await documentRun(ctx, handleCreateFolder, { record, recordId, parentId: args.parentFolderId ?? null, name: args.name }, "add the folder");
  if (isResult(body)) return requiredRefusal(ctx, body, "folder", teamId);
  await changed(ctx, "folder", String(body.id), String(args.name), "Created the folder.");
  return json({ folderId: body.id, code: body.code, name: args.name });
}

export async function createClient(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const teamId = args.teamId ? String(args.teamId) : await onlyTeam(ctx);
  if (isResult(teamId)) return teamId;
  const body = await recordRun(ctx, "client", "create", { teamId, clientName: args.name }, "add the client");
  if (isResult(body)) return requiredRefusal(ctx, body, "client", teamId);
  await changed(ctx, "client", String(body.id), String(args.name), "Created the client.");
  return json({ clientId: body.id, code: body.code, name: args.name, teamId });
}

/** The active engagement types, by name. */
async function engagementTypes(ctx: ToolContext): Promise<{ id: string; name: string }[]> {
  const { data, error } = await ctx.serviceClient.from("engagement_types").select("id, name").eq("is_active", true).order("name").limit(500);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((t) => ({ id: String(t.id), name: String(t.name) }));
}

export async function createEngagement(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const type = pickByName(await engagementTypes(ctx), String(args.type), "engagement type");
  if (!type.ok) return errorResult(type.error);
  const body = await recordRun(ctx, "engagement", "create", { clientId: args.clientId, engagementName: args.name, engagementTypeId: type.item.id }, "add the engagement");
  if (isResult(body)) {
    const client = await placeFor(ctx.serviceClient, ctx.callerId, "client", String(args.clientId));
    return requiredRefusal(ctx, body, "engagement", client?.teamId ?? null);
  }
  await changed(ctx, "engagement", String(body.engagementId), String(args.name), `Created the engagement, of type "${type.item.name}".`);
  return json({ engagementId: body.engagementId, code: body.code, name: args.name, type: type.item.name, teamId: body.teamId });
}

/**
 * A client's or engagement's answers with what an assistant sent put in: the standard fields' (by id) and the
 * extra ones' (by key), each sent only when one of its kind was given. An empty answer clears it.
 */
async function recordAnswers(
  ctx: ToolContext,
  kind: Place,
  teamId: string,
  sent: Record<string, string>,
  row: Row,
): Promise<{ standard?: Record<string, string>; custom?: Record<string, string>; all: { standard: Record<string, string>; custom: Record<string, string> } } | ToolResult> {
  const form = await loadFormFields(ctx.serviceClient, kind, teamId);
  const on = standardOn(kind, form.layout);
  const standardFields = STANDARD_FIELDS.filter((f) => on.includes(f.id));
  const extra = effectiveFields(form.organisation, form.team);
  const named = answersByKey([...standardFields.map((f) => ({ key: f.id, label: f.label })), ...extra.map((f) => ({ key: f.key, label: f.label }))], sent, `${kind} form`);
  if (!named.ok) return errorResult(named.error);
  const standard = standardFromRow(kind, row);
  const custom: Record<string, string> = { ...((row.custom ?? {}) as Record<string, string>) };
  let standardSent = false;
  let customSent = false;
  for (const [key, value] of Object.entries(named.answers)) {
    const into = on.includes(key) ? standard : custom;
    if (on.includes(key)) standardSent = true;
    else customSent = true;
    if (value) into[key] = value;
    else delete into[key];
  }
  return { ...(standardSent ? { standard } : {}), ...(customSent ? { custom } : {}), all: { standard, custom } };
}

export async function updateClient(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const clientId = String(args.clientId);
  const place = await placeFor(ctx.serviceClient, ctx.callerId, "client", clientId);
  if (!place?.seen) return errorResult("Client not found. Use list_clients to find one the person can see.");
  const { data: row, error } = await ctx.serviceClient.from("clients").select(`name, team_id, custom, ${standardColumns("client")}`).eq("id", clientId).maybeSingle();
  if (error) throw error;
  if (!row) return errorResult("Client not found. Use list_clients to find one the person can see.");
  const payload: Row = { clientId, clientName: args.name ?? row.name };
  let answered: { standard: Record<string, string>; custom: Record<string, string> } | undefined;
  if (args.fields) {
    const answers = await recordAnswers(ctx, "client", String(row.team_id), args.fields as Record<string, string>, row as Row);
    if (isResult(answers)) return answers;
    if (answers.standard) payload.standard = answers.standard;
    if (answers.custom) payload.custom = answers.custom;
    answered = answers.all;
  }
  const body = await recordRun(ctx, "client", "update", payload, "change the client");
  if (isResult(body)) {
    return requiredRefusal(ctx, body, "client", String(row.team_id), answered ?? { standard: standardFromRow("client", row as Row), custom: (row.custom ?? {}) as Record<string, string> });
  }
  const what = [args.name && args.name !== row.name ? `renamed it from "${row.name}"` : "", args.fields ? `answered ${Object.keys(args.fields).length} of its fields` : ""].filter(Boolean);
  await changed(ctx, "client", clientId, String(payload.clientName), `Changed the client: ${what.join(", ") || "saved it as it was"}.`);
  return json({ clientId, name: payload.clientName, saved: true });
}

export async function updateEngagement(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const engagementId = String(args.engagementId);
  const place = await placeFor(ctx.serviceClient, ctx.callerId, "engagement", engagementId);
  if (!place?.seen) return errorResult("Engagement not found. Use list_engagements to find one the person can see.");
  const { data: row, error } = await ctx.serviceClient.from("engagements")
    .select(`name, team_id, engagement_type_id, client_entity_id, custom, ${standardColumns("engagement")}`).eq("id", engagementId).maybeSingle();
  if (error) throw error;
  if (!row) return errorResult("Engagement not found. Use list_engagements to find one the person can see.");
  let typeId = String(row.engagement_type_id);
  let typeName: string | null = null;
  if (args.type) {
    const type = pickByName(await engagementTypes(ctx), String(args.type), "engagement type");
    if (!type.ok) return errorResult(type.error);
    typeId = type.item.id;
    typeName = type.item.name;
  }
  const payload: Row = {
    engagementId,
    engagementName: args.name ?? row.name,
    engagementTypeId: typeId,
    // Its client's side of the contract stays as it is.
    clientEntityId: row.client_entity_id ?? "",
    ...(args.status ? { status: args.status } : {}),
  };
  let answered: { standard: Record<string, string>; custom: Record<string, string> } | undefined;
  if (args.fields) {
    const answers = await recordAnswers(ctx, "engagement", String(row.team_id), args.fields as Record<string, string>, row as Row);
    if (isResult(answers)) return answers;
    if (answers.standard) payload.standard = answers.standard;
    if (answers.custom) payload.custom = answers.custom;
    answered = answers.all;
  }
  const body = await recordRun(ctx, "engagement", "update", payload, "change the engagement");
  if (isResult(body)) {
    return requiredRefusal(ctx, body, "engagement", String(row.team_id),
      answered ?? { standard: standardFromRow("engagement", row as Row), custom: (row.custom ?? {}) as Record<string, string> });
  }
  const what = [
    args.name && args.name !== row.name ? `renamed it from "${row.name}"` : "",
    typeName ? `type to "${typeName}"` : "",
    args.status ? `status to ${args.status}` : "",
    args.fields ? `answered ${Object.keys(args.fields).length} of its fields` : "",
  ].filter(Boolean);
  await changed(ctx, "engagement", engagementId, String(payload.engagementName), `Changed the engagement: ${what.join(", ") || "saved it as it was"}.`);
  return json({ engagementId, name: payload.engagementName, saved: true });
}
