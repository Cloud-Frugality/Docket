// Who has access to an item: reading its list, restricting it, and saving who is listed.

import type { ServiceClient } from "../_shared/service-client.ts";
import { internalError, jsonResponse } from "../_shared/http.ts";
import { callerLevel, LEVEL_OWN, type CallerTeams } from "../_shared/permissions.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { inspectionRefusal } from "../_shared/document-rules.ts";
import { accessChangeRefusal, accessSummary, mayManageAccess, ownWriteRefusal, parseAccessPeople, pastEndRefusal, parseAccessTarget, pathInReach, placeRefusal, type AccessTarget } from "../_shared/document-access.ts";
import { fileCanEdit, loadReach, placeFor, registerFor } from "../_shared/document-access-load.ts";
import { fileEntry, logDocumentEvent } from "../_shared/document-events-log.ts";
import { adminEntry, logAdminEvent, type AdminEventInput } from "../_shared/admin-events.ts";
import { audited } from "../_shared/audit-guard.ts";
import { ENTITY, REGISTER_COLUMNS, type MutationContext, type Row } from "../_shared/document-actions.ts";
import { type Reader } from "./reading.ts";

// The column that names each kind of item in document_access.
const ITEM_COLUMN: Record<string, string> = { client: "client_id", engagement: "engagement_id", folder: "folder_id", file: "family_id" };

export const ITEM_TABLE: Record<string, string> = { client: "clients", engagement: "engagements", folder: "document_folders" };

/** An item the access and share actions name, as the caller stands to it. */
interface AccessItem {
  target: AccessTarget;
  teamId: string;
  restricted: boolean;
  /** Restricted here or above. */
  locked: boolean;
  /** A file whose first version the caller uploaded. */
  uploadedByCaller: boolean;
  /** Can edit on it, by the visibility rule (team admins and global admins always). */
  canEdit: boolean;
  /** For a file, its latest version, which its history is written against. */
  file: Row | null;
  /** A client's, engagement's or folder's name, for the audit log. */
  name: string;
}

/** The item, if the caller sees it, or the response that refuses it. */
async function accessItem(
  serviceClient: ServiceClient,
  callerId: string,
  request: Request,
  target: AccessTarget,
  /** Set when the caller's Documents read is Own: their teams, for the admins' exception. */
  own: { caller: CallerTeams } | null,
): Promise<AccessItem | Response> {
  try {
    if (target.kind === "file") {
      const { data, error } = await registerFor(serviceClient, callerId, REGISTER_COLUMNS)
        .eq("record", target.record).eq("family_id", target.id).order("version", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as Row[];
      const latest = rows.find((r) => r.is_latest === true) ?? rows[0];
      if (!latest) return jsonResponse({ error: "Document not found." }, request, 404);
      // At Own, someone else's file they don't reach reads as not there, as it does in the list.
      // Its team's admins and global admins keep its locks whatever their role.
      const admin = own?.caller.globalAdmin || own?.caller.adminTeamIds.includes(String(latest.team_id));
      if (own && !admin && latest.file_uploaded_by !== callerId && !pathInReach(latest.path, await loadReach(serviceClient, callerId))) {
        return jsonResponse({ error: "Document not found." }, request, 404);
      }
      const [where, canEdit] = await Promise.all([
        placeFor(serviceClient, callerId, latest.folder_id ? "folder" : String(target.record), String(latest.folder_id ?? latest.record_id)),
        fileCanEdit(serviceClient, callerId, String(target.record), target.id),
      ]);
      return {
        target,
        teamId: String(latest.team_id),
        restricted: latest.restricted === true,
        locked: latest.restricted === true || where?.locked === true,
        // Whoever uploaded the file first is its uploader; a later version's doesn't make it theirs.
        // Once an admin has chosen who sees the file, only admins change it.
        uploadedByCaller: latest.file_uploaded_by === callerId && latest.access_by_admin !== true,
        canEdit,
        file: latest,
        name: String(latest.file_name ?? ""),
      };
    }
    const place = await placeFor(serviceClient, callerId, target.kind, target.id);
    const refused = placeRefusal(place, "read", target.kind);
    if (refused || !place) return jsonResponse({ error: refused?.error ?? "Not found." }, request, refused?.status ?? 404);
    const { data, error } = await serviceClient.from(ITEM_TABLE[target.kind]).select("restricted, name").eq("id", target.id).maybeSingle();
    if (error) throw error;
    return { target, teamId: place.teamId, restricted: data?.restricted === true, locked: place.locked, uploadedByCaller: false, canEdit: place.canEdit, file: null, name: String(data?.name ?? "") };
  } catch (error) {
    return internalError(request, error, "read item");
  }
}

/** Whether the caller manages an item's access (its restriction and the whole list), and whether they may at least give Can view. */
function standing(item: AccessItem, caller: CallerTeams, kind: AccessTarget["kind"], writeLevel: number): { manager: boolean; mayAdd: boolean } {
  const admin = caller.globalAdmin || caller.adminTeamIds.includes(item.teamId);
  // At Documents write Own, only for a file the caller uploaded.
  const ownOnly = ownWriteRefusal(writeLevel, kind, item.uploadedByCaller, admin) !== null;
  const manager = !ownOnly && mayManageAccess({
    globalAdmin: caller.globalAdmin,
    adminTeamIds: caller.adminTeamIds,
    teamId: item.teamId,
    uploadedByCaller: item.uploadedByCaller && writeLevel > 0,
  });
  return { manager, mayAdd: writeLevel > 0 && !ownOnly && !item.locked && item.canEdit };
}

/**
 * GET ?kind=client|engagement|folder|file&id=&record=: whether an item is restricted, who is listed on it
 * (people and teams, each Can view or Can edit until an end), who reaches it from a place above, and what
 * the caller may change. For a file, id is its family and record its table.
 */
export async function handleAccess(reader: Reader, request: Request, params: URLSearchParams, caller: CallerTeams) {
  const { serviceClient, callerId } = reader;
  const target = parseAccessTarget({ kind: params.get("kind"), id: params.get("id"), record: params.get("record") });
  if ("error" in target) return jsonResponse({ error: target.error }, request, 400);
  const item = await accessItem(serviceClient, callerId, request, target, reader.own ? { caller } : null);
  if (item instanceof Response) return item;
  const column = ITEM_COLUMN[target.kind];
  const [writeLevel, listed, over] = await Promise.all([
    callerLevel(serviceClient, callerId, ENTITY, "write"),
    serviceClient.from("document_access").select("profile_id, team_id, can_edit, expires_at, added_by, created_at").eq(column, target.id).order("created_at"),
    serviceClient.rpc("document_access_above", { p_kind: target.kind, p_id: target.id }),
  ]);
  if (listed.error ?? over.error) return internalError(request, listed.error ?? over.error, "read access");
  const rows = (listed.data ?? []) as Row[];
  const aboveData = (over.data ?? {}) as { hiddenBy?: { kind: string; name: string } | null; rows?: Row[] };
  const above = aboveData.rows ?? [];
  const idsOf = (from: Row[], key: string) => from.map((r) => r[key]).filter((id): id is string => typeof id === "string");
  const personIds = idsOf(rows, "profile_id");
  const teamIds = [...new Set([item.teamId, ...idsOf(rows, "team_id"), ...idsOf(above, "team_id")])];
  const [names, teams, working] = await Promise.all([
    buildDisplayNameMap(serviceClient, new Set([...personIds, ...idsOf(rows, "added_by"), ...idsOf(above, "profile_id")])),
    serviceClient.from("teams").select("id, name").in("id", teamIds),
    // Which of the people listed are still active: set_access refuses a list with anyone who is not, so the app marks them.
    personIds.length > 0 ? serviceClient.from("profiles").select("id").in("id", personIds).eq("status", "active") : Promise.resolve({ data: [], error: null }),
  ]);
  if (teams.error) return internalError(request, teams.error, "read teams");
  if (working.error) return internalError(request, working.error, "read people");
  const activeIds = new Set(((working.data ?? []) as Row[]).map((p) => String(p.id)));
  const teamNames = new Map(((teams.data ?? []) as Row[]).map((t) => [String(t.id), String(t.name)]));
  const nameOf = (row: Row) => (typeof row.team_id === "string" ? (teamNames.get(row.team_id) ?? "Unknown") : (names.get(String(row.profile_id)) ?? "Unknown"));
  const now = Date.now();
  const { manager, mayAdd } = standing(item, caller, target.kind, writeLevel);
  // Who gets in without being listed, so the app doesn't offer them: the team's admins and the global admins
  // always (admins), and the rest of the team while nothing restricts it (members). Only for someone who can
  // add people.
  let admins: string[] = [];
  let members: string[] = [];
  if (manager || mayAdd) {
    const [inTeam, global] = await Promise.all([
      serviceClient.from("team_members").select("user_id, role").eq("team_id", item.teamId),
      serviceClient.rpc("global_admin_ids"),
    ]);
    if (inTeam.error ?? global.error) return internalError(request, inTeam.error ?? global.error, "read who has access");
    const team = (inTeam.data ?? []) as Row[];
    const globalIds = ((global.data ?? []) as unknown[]).map((row) => String(row && typeof row === "object" ? Object.values(row)[0] : row));
    admins = [...new Set([...team.filter((m) => m.role === "team_admin").map((m) => String(m.user_id)), ...globalIds])];
    members = team.map((m) => String(m.user_id));
  }
  // The whole list is for those who may change the item; everyone else sees only their own way in.
  const seesAll = manager || item.canEdit;
  const mine = (row: Row) => row.profile_id === callerId || (typeof row.team_id === "string" && caller.teamIds.includes(row.team_id));
  return jsonResponse({
    access: {
      kind: target.kind,
      id: target.id,
      record: target.record,
      restricted: item.restricted,
      locked: item.locked,
      // The place above that restricts it, when it is not restricted itself.
      hiddenBy: !item.restricted && item.locked ? (aboveData.hiddenBy ?? null) : null,
      teamId: item.teamId,
      teamName: teamNames.get(item.teamId) ?? "",
      people: rows.filter((r) => seesAll || mine(r)).map((r) => ({
        personId: r.profile_id ?? null,
        teamId: r.team_id ?? null,
        name: nameOf(r),
        canEdit: r.can_edit === true,
        active: typeof r.team_id === "string" || activeIds.has(String(r.profile_id)),
        expiresAt: r.expires_at ?? null,
        expired: typeof r.expires_at === "string" && Date.parse(r.expires_at) <= now,
        addedBy: typeof r.added_by === "string" ? (names.get(r.added_by) ?? null) : null,
        // Whoever manages may change any row; someone who only gives Can view, the rows they gave.
        mine: manager || (mayAdd && r.added_by === callerId),
      })),
      above: above.filter((r) => seesAll || mine(r)).map((r) => ({
        personId: r.profile_id ?? null,
        teamId: r.team_id ?? null,
        name: nameOf(r),
        canEdit: r.can_edit === true,
        expiresAt: r.expires_at ?? null,
        fromKind: r.from_kind,
        fromName: r.from_name,
      })),
      // Not offered when adding: they have access without being listed.
      admins,
      members,
      // Restricting it and changing anyone on the list.
      canEdit: manager,
      // Giving Can view, and changing the rows the caller gave.
      canShare: manager || mayAdd,
    },
  }, request);
}

/**
 * POST { kind, id, record?, restricted, people: [{ personId | teamId, canEdit, expiresAt? }] }: restrict an
 * item or not, and save its whole list. For global admins and the item's team admins; a file's uploader may
 * for their own file. Anyone else who can edit it may give Can view rows and change or take back the ones
 * they gave, where nothing is restricted (accessChangeRefusal). At Documents write Own, only for a file the
 * caller uploaded.
 */
export async function handleSetAccess(ctx: MutationContext): Promise<Response> {
  const { serviceClient, callerId, request, payload } = ctx;
  const target = parseAccessTarget(payload);
  if ("error" in target) return jsonResponse({ error: target.error }, request, 400);
  if (typeof payload.restricted !== "boolean") return jsonResponse({ error: "restricted must be true or false." }, request, 400);
  const people = parseAccessPeople(payload.people);
  if ("error" in people) return jsonResponse({ error: people.error }, request, 400);
  const item = await accessItem(serviceClient, callerId, request, target, ctx.readLevel === LEVEL_OWN ? { caller: ctx.caller } : null);
  if (item instanceof Response) return item;
  const writeLevel = await callerLevel(serviceClient, callerId, ENTITY, "write");
  const admin = ctx.caller.globalAdmin || ctx.caller.adminTeamIds.includes(item.teamId);
  const ownOnly = ownWriteRefusal(writeLevel, target.kind, item.uploadedByCaller, admin);
  if (ownOnly) return jsonResponse({ error: ownOnly }, request, 403);
  const { manager, mayAdd } = standing(item, ctx.caller, target.kind, writeLevel);

  const column = ITEM_COLUMN[target.kind];
  const { data: listed, error: listError } = await serviceClient.from("document_access").select("profile_id, team_id, can_edit, expires_at, added_by").eq(column, target.id);
  if (listError) return internalError(request, listError, "read access");
  const before = ((listed ?? []) as Row[]).map((r) => ({
    personId: typeof r.profile_id === "string" ? r.profile_id : null,
    teamId: typeof r.team_id === "string" ? r.team_id : null,
    canEdit: r.can_edit === true,
    expiresAt: typeof r.expires_at === "string" ? new Date(r.expires_at).toISOString() : null,
    addedBy: typeof r.added_by === "string" ? r.added_by : null,
  }));
  const refused = accessChangeRefusal({
    manager,
    mayAdd,
    locked: item.locked,
    callerId,
    restrictedNow: item.restricted,
    restrictedWanted: payload.restricted,
    before,
    after: people,
  });
  if (refused) return jsonResponse({ error: refused }, request, 403);
  const pastEnd = pastEndRefusal(before, people, new Date());
  if (pastEnd) return jsonResponse({ error: pastEnd }, request, 400);
  // A file not yet checked is not opened to more people by someone who only shares it.
  if (!manager && item.file) {
    const unchecked = inspectionRefusal(item.file.inspection, item.file.inspection_note);
    if (unchecked) return jsonResponse({ error: unchecked }, request, 409);
  }

  const personIds = people.flatMap((p) => (p.personId ? [p.personId] : []));
  const teamIds = people.flatMap((p) => (p.teamId ? [p.teamId] : []));
  const [active, teams] = await Promise.all([
    personIds.length > 0 ? serviceClient.from("profiles").select("id").in("id", personIds).eq("status", "active") : Promise.resolve({ data: [], error: null }),
    teamIds.length > 0 ? serviceClient.from("teams").select("id").in("id", teamIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (active.error ?? teams.error) return internalError(request, active.error ?? teams.error, "read people");
  if ((active.data ?? []).length !== personIds.length) return jsonResponse({ error: "Everyone listed must be an active person." }, request, 400);
  if ((teams.data ?? []).length !== teamIds.length) return jsonResponse({ error: "One of those teams does not exist." }, request, 400);

  const summary = accessSummary(payload.restricted, personIds.length, teamIds.length);
  const event: AdminEventInput = {
    actor: callerId,
    action: "access_set",
    targetKind: target.kind,
    targetId: target.id,
    teamId: item.teamId,
    detail: { name: item.name, restricted: payload.restricted, people },
    audited: true,
  };
  // Who may see something is in the audit log before it changes.
  const failed = await audited(serviceClient, request, item.file ? fileEntry(item.file, "access_changed", callerId, summary) : adminEntry(event), async () => {
    const { error } = await serviceClient.rpc("replace_document_access", {
      p_kind: target.kind,
      p_id: target.id,
      p_record: target.record,
      p_restricted: payload.restricted,
      p_people: people.map((p) => p.personId),
      p_teams: people.map((p) => p.teamId),
      p_can_edit: people.map((p) => p.canEdit),
      p_expires: people.map((p) => p.expiresAt),
      p_by: callerId,
      p_by_admin: admin,
      p_manage: manager,
    });
    return error ? internalError(request, error, "save access") : null;
  });
  if (failed) return failed;
  if (item.file) await logDocumentEvent(serviceClient, item.file, "access_changed", callerId, summary, true);
  else await logAdminEvent(serviceClient, event);
  return jsonResponse({ message: "Access saved." }, request);
}
