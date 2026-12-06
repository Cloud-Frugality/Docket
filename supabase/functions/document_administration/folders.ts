// Folders on the Documents page: making, renaming, moving and deleting one, and giving a record its template's folders.

import { internalError, jsonResponse } from "../_shared/http.ts";
import { callerLevel, LEVEL_ALL } from "../_shared/permissions.ts";
import { isUuid } from "../_shared/validation.ts";
import { folderDeleteRefusal, folderMoveRefusal, parseFolderName } from "../_shared/document-folders.ts";
import { addTemplateFolders } from "../_shared/folder-template-apply.ts";
import { checkFormAnswers } from "../_shared/form-field-sets.ts";
import { ENTITY, folderOwner, foldersOffRefusal, isRegister, namedFolder, namedPlace, type MutationContext, type Row } from "../_shared/document-actions.ts";

/** Folders are kept by whoever may change every document. Null to proceed. */
async function folderKeeperRefusal(ctx: MutationContext): Promise<Response | null> {
  if ((await callerLevel(ctx.serviceClient, ctx.callerId, ENTITY, "write")) >= LEVEL_ALL) return null;
  return jsonResponse({ error: "Only someone who can change every document can keep folders." }, ctx.request, 403);
}

const SAME_NAME = "A folder of that name is already here.";

const isDuplicate = (error: unknown) => (error as { code?: string } | null)?.code === "23505";

/** POST { record, recordId, parentId?, name, custom? }: a new folder on a
 *  client or an engagement, or inside one of its folders. `custom` answers
 *  the folder form's fields. */
export async function handleCreateFolder(ctx: MutationContext): Promise<Response> {
  const { serviceClient, callerId, request, payload } = ctx;
  const refused = (await foldersOffRefusal(ctx)) ?? (await folderKeeperRefusal(ctx));
  if (refused) return refused;
  const record = typeof payload.record === "string" ? payload.record : "";
  const recordId = typeof payload.recordId === "string" ? payload.recordId : "";
  if (!isRegister(record) || !isUuid(recordId)) return jsonResponse({ error: "Invalid record." }, request, 400);
  const parsed = parseFolderName(payload.name);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, request, 400);

  // It needs Can edit where it goes: the folder it sits in, or the record itself.
  let parentId: string | null = null;
  let teamId: string;
  if (payload.parentId) {
    const parent = await namedFolder(ctx, payload.parentId);
    if (parent instanceof Response) return parent;
    // A folder sits inside a folder of the same record.
    if (parent[folderOwner(record)] !== recordId) return jsonResponse({ error: "That folder is on another record." }, request, 400);
    parentId = String(parent.id);
    teamId = String(parent.team_id);
  } else {
    const place = await namedPlace(ctx, record, recordId, "write");
    if (place instanceof Response) return place;
    teamId = place.teamId;
  }
  // Checked even when nothing is sent, since a field may be required.
  let answers;
  try {
    answers = await checkFormAnswers(serviceClient, "folder", teamId, payload.custom ?? {});
  } catch (fieldsError) {
    return internalError(request, fieldsError, "read folder fields");
  }
  if (!answers.ok) return jsonResponse({ error: answers.error }, request, 400);

  const { data, error } = await serviceClient
    .from("document_folders")
    .insert({ [folderOwner(record)]: recordId, parent_id: parentId, name: parsed.name, custom: answers.values, created_by: callerId })
    .select("id")
    .single();
  if (isDuplicate(error)) return jsonResponse({ error: SAME_NAME }, request, 409);
  // The client or engagement named isn't there.
  if ((error as { code?: string } | null)?.code === "23503") return jsonResponse({ error: "Record not found." }, request, 404);
  if (error || !data) return internalError(request, error, "create folder");
  return jsonResponse({ message: "Folder created.", id: data.id }, request);
}

/** POST { folderId, name, custom? }: without `custom` its answers stay as they are. */
export async function handleRenameFolder(ctx: MutationContext): Promise<Response> {
  const { serviceClient, request, payload } = ctx;
  const refused = await folderKeeperRefusal(ctx);
  if (refused) return refused;
  const folder = await namedFolder(ctx, payload.folderId);
  if (folder instanceof Response) return folder;
  const parsed = parseFolderName(payload.name);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, request, 400);
  let custom: Record<string, string> | null = null;
  if (payload.custom !== undefined) {
    let answers;
    try {
      answers = await checkFormAnswers(serviceClient, "folder", String(folder.team_id), payload.custom, folder.custom);
    } catch (fieldsError) {
      return internalError(request, fieldsError, "read folder fields");
    }
    if (!answers.ok) return jsonResponse({ error: answers.error }, request, 400);
    custom = answers.values;
  }
  const { error } = await serviceClient.from("document_folders").update({ name: parsed.name, ...(custom ? { custom } : {}) }).eq("id", folder.id);
  if (isDuplicate(error)) return jsonResponse({ error: SAME_NAME }, request, 409);
  if (error) return internalError(request, error, "rename folder");
  return jsonResponse({ message: "Folder renamed." }, request);
}

/** POST { folderId, parentId | null }: move a folder and all that is in it under another folder of the same
 *  client or engagement, or onto the record itself. Its path and lock follow from where it lands (triggers). */
export async function handleMoveFolder(ctx: MutationContext): Promise<Response> {
  const { serviceClient, request, payload } = ctx;
  const refused = await folderKeeperRefusal(ctx);
  if (refused) return refused;
  const folder = await namedFolder(ctx, payload.folderId);
  if (folder instanceof Response) return folder;
  const where = (row: Record<string, unknown>) =>
    row.engagement_id ? { record: "engagement", recordId: String(row.engagement_id) } : { record: "client", recordId: String(row.client_id) };
  const from = where(folder);
  let parentId: string | null = null;
  let target: { record: string; recordId: string; path: string[] } | null = null;
  if (payload.parentId !== null && payload.parentId !== undefined) {
    const parent = await namedFolder(ctx, payload.parentId);
    if (parent instanceof Response) return parent;
    const { data, error } = await serviceClient.from("document_folders").select("path").eq("id", parent.id).maybeSingle();
    if (error) return internalError(request, error, "read folder");
    parentId = String(parent.id);
    target = { ...where(parent), path: ((data?.path ?? []) as unknown[]).map(String) };
  } else {
    // Onto the record itself, so the caller has to be able to change it.
    const place = await namedPlace(ctx, from.record, from.recordId, "write");
    if (place instanceof Response) return place;
  }
  const refusal = folderMoveRefusal({ id: String(folder.id), ...from }, target);
  if (refusal) return jsonResponse({ error: refusal }, request, 400);
  if ((folder.parent_id ?? null) === parentId) return jsonResponse({ message: "Folder moved." }, request);
  const { error } = await serviceClient.from("document_folders").update({ parent_id: parentId }).eq("id", folder.id);
  if (isDuplicate(error)) return jsonResponse({ error: SAME_NAME }, request, 409);
  if (error) return internalError(request, error, "move folder");
  return jsonResponse({ message: "Folder moved." }, request);
}

/** POST { folderId }: only an empty folder goes. A removed file still counts,
 *  so it comes back into its folder and under the folder's lock. */
export async function handleDeleteFolder(ctx: MutationContext): Promise<Response> {
  const { serviceClient, request, payload } = ctx;
  const refused = await folderKeeperRefusal(ctx);
  if (refused) return refused;
  const folder = await namedFolder(ctx, payload.folderId);
  if (folder instanceof Response) return folder;
  // A file with a live version counts as a file; one whose every version is in the bin as removed.
  const [folders, files, removed] = await Promise.all([
    serviceClient.from("document_folders").select("id", { count: "exact", head: true }).eq("parent_id", folder.id),
    serviceClient.from("files").select("id", { count: "exact", head: true }).eq("folder_id", folder.id).is("archived_at", null),
    serviceClient.from("files").select("id", { count: "exact", head: true }).eq("folder_id", folder.id).not("archived_at", "is", null),
  ]);
  const failed = folders.error ?? files.error ?? removed.error;
  if (failed) return internalError(request, failed, "read folder contents");
  const refusal = folderDeleteRefusal({ folders: folders.count ?? 0, files: files.count ?? 0, removedFiles: removed.count ?? 0 });
  if (refusal) return jsonResponse({ error: refusal }, request, 400);
  const { error } = await serviceClient.from("document_folders").delete().eq("id", folder.id);
  // Something was put in it between the count and now: the database keeps the folder.
  if ((error as { code?: string } | null)?.code === "23503") {
    return jsonResponse({ error: folderDeleteRefusal({ folders: 0, files: 1, removedFiles: 0 }) }, request, 400);
  }
  if (error) return internalError(request, error, "delete folder");
  return jsonResponse({ message: "Folder deleted." }, request);
}

/** POST { record, recordId }: give a client or engagement the folders of its
 *  template, leaving the folders it has. */
export async function handleApplyTemplate(ctx: MutationContext): Promise<Response> {
  const { serviceClient, callerId, request, payload } = ctx;
  const refused = (await foldersOffRefusal(ctx)) ?? (await folderKeeperRefusal(ctx));
  if (refused) return refused;
  const record = typeof payload.record === "string" ? payload.record : "";
  const recordId = typeof payload.recordId === "string" ? payload.recordId : "";
  if ((record !== "client" && record !== "engagement") || !isUuid(recordId)) return jsonResponse({ error: "Invalid record." }, request, 400);
  const place = await namedPlace(ctx, record, recordId, "write");
  if (place instanceof Response) return place;

  const { data: found, error } = record === "engagement"
    ? await serviceClient.from("engagements").select("id, team_id, engagement_type_id").eq("id", recordId).maybeSingle()
    : await serviceClient.from("clients").select("id").eq("id", recordId).maybeSingle();
  if (error) return internalError(request, error, "read record");
  if (!found) return jsonResponse({ error: "Record not found." }, request, 404);
  const of = found as Row;
  try {
    const made = await addTemplateFolders(serviceClient, record, recordId, callerId, {
      teamId: typeof of.team_id === "string" ? of.team_id : null,
      engagementTypeId: typeof of.engagement_type_id === "string" ? of.engagement_type_id : null,
    });
    if (made === null) return jsonResponse({ error: "There is no folder template for this. Add one in Settings, under Folder Templates." }, request, 400);
    return jsonResponse({ message: made === 0 ? "It already has every folder of its template." : "Folders added.", created: made }, request);
  } catch (applyError) {
    return internalError(request, applyError, "apply folder template");
  }
}
