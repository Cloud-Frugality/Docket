// The tools an assistant calls, each run through the app's own handlers as the person, so it sees and does
// no more than they could in the app. The document handlers come from document_administration, the client and
// engagement ones from their functions and the board ones from board_administration; the deploy ships them
// beside this function. Each change is also a line in the audit log saying an assistant made it, and which.

import type { ServiceClient } from "../_shared/service-client.ts";
import { callerTeams, LEVEL_OWN, requirePermission } from "../_shared/permissions.ts";
import { DOWNLOADS_AN_HOUR, RATE_LIMIT_RESPONSE, takeDownloadToken, takeHeavyReadToken, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { downloadCeilingReached, logAdminEvent, type AdminEventInput } from "../_shared/admin-events.ts";
import { clientsFor, engagementsFor, folderPaths, loadReach, placeFor, registerFor } from "../_shared/document-access-load.ts";
import { ENTITY, handleMoveDocument, handleRenameDocument, type MutationContext } from "../_shared/document-actions.ts";
import { likeExact } from "../_shared/validation.ts";
import { writeAudit } from "../_shared/audit.ts";
import { BOARDS_OFF } from "../_shared/boards.ts";
import { allowedDocumentTypes } from "../_shared/document-categories.ts";
import { loadFormFields } from "../_shared/form-field-sets.ts";
import { effectiveFields, STANDARD_FIELDS } from "../_shared/form-fields.ts";
import { uploadKindOf } from "../_shared/upload-rules.ts";
import { clientDocumentConfig, engagementDocumentConfig, type RecordContext } from "../_shared/record-documents.ts";
import { endingOf, fileText, type FileText } from "../_shared/file-text.ts";
import {
  capText, cardLink, changesSomething, fileLink, matchPeople, MAX_FILE_TEXT, parseToolArgs, pickByName, requiredFieldsRefusal, uploadBytes,
  type Person, type ToolArgs,
} from "../_shared/mcp-tools.ts";
import { errorResult, textResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import type { Reader } from "../document_administration/reading.ts";
import { handleFolders, handleList, handleVersions } from "../document_administration/lists.ts";
import { handleUrl, STORED_FILE_MISSING } from "../document_administration/reads.ts";
import { handleCreateFolder } from "../document_administration/folders.ts";
import { MUTATIONS as CLIENT_MUTATIONS } from "../client_administration/actions.ts";
import { MUTATIONS as ENGAGEMENT_MUTATIONS, ownEngagementRefusal } from "../engagement_administration/actions.ts";
import { boardPeople, boardsEnabled, callerOf, loadBoard, type BoardContext } from "../board_administration/context.ts";
import { MUTATIONS as BOARD_MUTATIONS, READS as BOARD_READS } from "../board_administration/actions.ts";

type Row = Record<string, unknown>;
type Place = "client" | "engagement";

/** Who is asking: the person, and the app asking for them. */
export interface ToolContext {
  request: Request;
  serviceClient: ServiceClient;
  callerId: string;
  clientId: string;
  clientName: string;
}

const json = (value: unknown) => textResult(JSON.stringify(value));
const TOO_MANY = errorResult(RATE_LIMIT_RESPONSE.error);

/**
 * A handler's answer: its body, or the tool error carrying its message. A handler's own failure says only that
 * something went wrong, so it is told with what was being done.
 */
async function read(response: Response, doing = "do that"): Promise<Row | ToolResult> {
  const body = await response.json().catch(() => ({})) as Row;
  if (response.ok) return body;
  if (response.status >= 500 || typeof body.error !== "string") return errorResult(`Docket couldn't ${doing} just now. Try again in a minute.`);
  return errorResult(body.error);
}
const isResult = (value: unknown): value is ToolResult => !!value && typeof value === "object" && "content" in value;

/** A line in the audit log saying the app searched for the person. */
function searched(ctx: ToolContext, detail: string) {
  return writeAudit(ctx.serviceClient, { actor: ctx.callerId, action: "assistant_searched", kind: "assistant", targetId: ctx.clientId, targetName: ctx.clientName, detail });
}

/** A line in the audit log, on the thing changed, saying the app changed it for the person. */
function changed(ctx: ToolContext, kind: string, targetId: string, targetName: string, what: string) {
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
const posted = (ctx: ToolContext) => new Request(ctx.request.url, { method: "POST", headers: ctx.request.headers });

// ---------------------------------------------------------------- files

/** The person as the Documents page reads for them, or the refusal. */
async function documentReader(ctx: ToolContext): Promise<{ reader: Reader; level: number } | ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, ENTITY, "read");
  if (!perm.ok) return errorResult(perm.error);
  const reach = await loadReach(ctx.serviceClient, ctx.callerId);
  return { reader: { serviceClient: ctx.serviceClient, callerId: ctx.callerId, own: perm.level === LEVEL_OWN, uploader: null, reach, teamId: null }, level: perm.level };
}

const fileOf = (d: Row) => ({
  fileId: d.familyId,
  name: d.fileName,
  client: d.clientName ?? null,
  engagement: d.record === "engagement" ? d.recordName : null,
  ...(Array.isArray(d.folderPath) ? { folder: d.folderPath.join(" / ") } : {}),
  category: d.documentType ?? null,
  status: d.status ?? null,
  approval: d.approvalState ?? null,
  version: d.version,
  uploadedBy: d.uploadedByDisplayName ?? null,
  createdAt: d.createdAtUtc ?? null,
  link: fileLink({ record: d.record, id: d.id, recordId: d.recordId, folderId: d.folderId, familyId: d.familyId }),
});

async function searchFiles(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const docs = await documentReader(ctx);
  if (isResult(docs)) return docs;
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const params = new URLSearchParams({ limit: String(args.limit ?? 20), paths: "true" });
  if (args.words) params.set("search", String(args.words));
  if (args.clientId) params.set("clientIds", String(args.clientId));
  if (args.engagementId) params.set("recordIds", String(args.engagementId));
  if (args.folderId) {
    params.set("folderId", String(args.folderId));
    params.set("under", "true");
  }
  const body = await read(await handleList(docs.reader, ctx.request, params), "search the files");
  if (isResult(body)) return body;
  await searched(ctx, args.words ? `Files: "${args.words}"` : "Files in a place");
  const files = ((body.documents ?? []) as Row[]).map(fileOf);
  return json({ files, total: body.total, more: Number(body.total ?? 0) > files.length });
}

async function listClients(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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

async function listEngagements(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const perm = await requirePermission(ctx.serviceClient, ctx.callerId, "Engagements", "read");
  if (!perm.ok) return errorResult(perm.error);
  // Own on Engagements is the ones a team of theirs owns.
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  if (perm.level === LEVEL_OWN && teams.teamIds.length === 0) return json([]);
  let query = engagementsFor(ctx.serviceClient, ctx.callerId, "id, code, name, status, start_date, end_date, engagement_types(name)")
    .is("archived_at", null).eq("client_id", String(args.clientId));
  if (perm.level === LEVEL_OWN) query = query.in("team_id", [...teams.teamIds]);
  const { data, error } = await query.order("name").order("id").limit(500);
  if (error) throw error;
  return json(((data ?? []) as Row[]).map((e) => ({
    engagementId: e.id, code: e.code, name: e.name, status: e.status, type: (e.engagement_types as Row | null)?.name ?? null,
    startDate: e.start_date ?? null, endDate: e.end_date ?? null,
  })));
}

async function listFolders(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const docs = await documentReader(ctx);
  if (isResult(docs)) return docs;
  const params = args.clientId
    ? new URLSearchParams({ record: "client", recordId: String(args.clientId) })
    : new URLSearchParams({ record: "engagement", recordId: String(args.engagementId) });
  const body = await read(await handleFolders(docs.reader, ctx.request, params), "list the folders");
  if (isResult(body)) return body;
  return json(((body.folders ?? []) as Row[]).map((f) => ({ folderId: f.id, parentId: f.parentId, name: f.name, files: f.files })));
}

/** A file's versions, newest first, as the Documents page gives them to the person. */
async function versionsOf(ctx: ToolContext, fileId: string): Promise<{ reader: Reader; level: number; versions: Row[] } | ToolResult> {
  const docs = await documentReader(ctx);
  if (isResult(docs)) return docs;
  const { data, error } = await registerFor(ctx.serviceClient, ctx.callerId, "record", undefined, docs.reader.own).eq("family_id", fileId).limit(1);
  if (error) throw error;
  const record = (data as Row[] | null)?.[0]?.record;
  if (typeof record !== "string") return errorResult("File not found. Use search_files to find a file the person can see.");
  const body = await read(await handleVersions(docs.reader, ctx.request, new URLSearchParams({ record, familyId: fileId })), "read the file's versions");
  if (isResult(body)) return body;
  const versions = (body.versions ?? []) as Row[];
  return versions.length ? { ...docs, versions } : errorResult("File not found. Use search_files to find a file the person can see.");
}

const latestOf = (versions: Row[]) => versions.find((v) => !v.archivedAtUtc) ?? versions[0];

/** The file's latest version that is not in the recycle bin, or why there is none. */
async function liveLatest(ctx: ToolContext, fileId: string): Promise<{ reader: Reader; level: number; latest: Row } | ToolResult> {
  const found = await versionsOf(ctx, fileId);
  if (isResult(found)) return found;
  const latest = found.versions.find((v) => !v.archivedAtUtc);
  if (!latest) return errorResult("That file is in the recycle bin. Restore it in Docket first.");
  return { reader: found.reader, level: found.level, latest };
}

async function getFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await versionsOf(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const latest = latestOf(found.versions);
  const folderId = typeof latest.folderId === "string" ? latest.folderId : null;
  const paths = folderId ? await folderPaths(ctx.serviceClient, ctx.callerId, [folderId]) : new Map<string, string[]>();
  return json({
    ...fileOf(latest),
    folder: folderId ? (paths.get(folderId) ?? []).join(" / ") : null,
    reference: latest.reference ?? null,
    effectiveFrom: latest.effectiveFrom ?? null,
    effectiveTo: latest.effectiveTo ?? null,
    note: latest.note ?? null,
    submittedAt: latest.submittedAtUtc ?? null,
    submittedBy: latest.submittedByDisplayName ?? null,
    onHold: latest.onHold === true,
    retainUntil: latest.retainUntil ?? null,
    fields: latest.custom ?? {},
    updatedAt: latest.updatedAtUtc ?? null,
    updatedBy: latest.updatedByDisplayName ?? null,
    sizeBytes: latest.sizeBytes,
    versions: found.versions.map((v) => ({
      version: v.version,
      name: v.fileName,
      uploadedBy: v.uploadedByDisplayName ?? null,
      createdAt: v.createdAtUtc ?? null,
      status: v.status ?? null,
      approval: v.approvalState ?? null,
      inRecycleBin: !!v.archivedAtUtc,
    })),
  });
}

const READABLE = ["txt", "csv", "md", "json", "xml", "drawio", "docx", "xlsx", "pptx", "odt", "ods", "odp", "eml", "pdf"];

/** A PDF's words, through unpdf (pdf.js built to run without a browser). Loaded only when a PDF is read. */
async function pdfText(bytes: Uint8Array): Promise<FileText> {
  try {
    const { extractText, getDocumentProxy } = await import("npm:unpdf@3.1.0");
    const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
    return { ok: true, text: String(text ?? "").trim() };
  } catch (error) {
    console.error("pdf text:", error instanceof Error ? error.message : error);
    return { ok: false, error: "This PDF could not be read." };
  }
}

async function readFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await versionsOf(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const version = args.version === undefined ? latestOf(found.versions) : found.versions.find((v) => v.version === args.version);
  if (!version) return errorResult(`That file has no version ${args.version}. It has versions 1 to ${Math.max(...found.versions.map((v) => Number(v.version)))}.`);
  if (version.archivedAtUtc) return errorResult("That version is in the recycle bin.");
  const name = String(version.fileName ?? "");
  if (!READABLE.includes(endingOf(name))) return errorResult(`A .${endingOf(name) || "file"} file can't be read as text.`);
  // A read is a download, from the same buckets as the app's.
  if (!(await takeDownloadToken(ctx.serviceClient, ctx.callerId, downloadCeilingReached(ctx.serviceClient, ctx.callerId, DOWNLOADS_AN_HOUR)))) return TOO_MANY;
  const params = new URLSearchParams({ record: String(version.record), documentId: String(version.id), purpose: "assistant" });
  const link = await read(await handleUrl(found.reader, ctx.request, params, found.level), "fetch the file");
  if (isResult(link)) return link;
  const fetched = await fetch(String(link.url));
  // Signed a moment ago, so not there now means its stored contents are missing.
  if (fetched.status === 400 || fetched.status === 404) return errorResult(STORED_FILE_MISSING);
  if (!fetched.ok) return errorResult("Docket's storage didn't give the file just now. Try again in a minute.");
  const bytes = new Uint8Array(await fetched.arrayBuffer());
  const words = endingOf(name) === "pdf" ? await pdfText(bytes) : await fileText(bytes, name);
  if (!words.ok) return errorResult(words.error);
  const { text, cut } = capText(words.text);
  const head = `${name} (version ${version.version})`;
  return textResult(`${head}\n\n${text || "(No text in this file.)"}${cut ? `\n\n[Cut at ${MAX_FILE_TEXT.toLocaleString("en-GB")} characters.]` : ""}`);
}

// ---------------------------------------------------------------- places

/** A client's or an engagement's handlers run as their function runs them: its access role first, at its level. */
async function recordRun(ctx: ToolContext, kind: Place, action: string, payload: Row, doing: string): Promise<Row | ToolResult> {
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
async function documentRun(ctx: ToolContext, run: (m: MutationContext) => Promise<Response>, payload: Row, doing: string): Promise<Row | ToolResult> {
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
async function folderHome(ctx: ToolContext, folderId: string): Promise<{ record: Place; recordId: string; teamId: string } | ToolResult> {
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
async function onlyTeam(ctx: ToolContext): Promise<string | ToolResult> {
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
 * When a handler refused because a form's field needs an answer: the refusal naming every required field on the
 * form, as an assistant fills in none of them. Any other refusal is given as it came.
 */
async function requiredRefusal(ctx: ToolContext, refused: ToolResult, kind: "client" | "engagement" | "folder", teamId: string | null): Promise<ToolResult> {
  const said = refused.content[0]?.text ?? "";
  if (!/ is required\.$/.test(said)) return refused;
  try {
    const form = await loadFormFields(ctx.serviceClient, kind, teamId);
    const labels = [
      ...STANDARD_FIELDS.filter((f) => form.required.includes(f.id)).map((f) => f.label),
      ...effectiveFields(form.organisation, form.team).filter((f) => f.required).map((f) => f.label),
    ];
    const message = requiredFieldsRefusal(kind, labels);
    return message ? errorResult(message) : refused;
  } catch (error) {
    console.error("mcp required fields:", error instanceof Error ? error.message : error);
    return refused;
  }
}

async function createFolder(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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

async function createClient(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const teamId = args.teamId ? String(args.teamId) : await onlyTeam(ctx);
  if (isResult(teamId)) return teamId;
  const body = await recordRun(ctx, "client", "create", { teamId, clientName: args.name }, "add the client");
  if (isResult(body)) return requiredRefusal(ctx, body, "client", teamId);
  await changed(ctx, "client", String(body.id), String(args.name), "Created the client.");
  return json({ clientId: body.id, code: body.code, name: args.name, teamId });
}

async function createEngagement(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const { data, error } = await ctx.serviceClient.from("engagement_types").select("id, name").eq("is_active", true).order("name").limit(200);
  if (error) throw error;
  const type = pickByName(((data ?? []) as Row[]).map((t) => ({ id: String(t.id), name: String(t.name) })), String(args.type), "engagement type");
  if (!type.ok) return errorResult(type.error);
  const body = await recordRun(ctx, "engagement", "create", { clientId: args.clientId, engagementName: args.name, engagementTypeId: type.item.id }, "add the engagement");
  if (isResult(body)) {
    const client = await placeFor(ctx.serviceClient, ctx.callerId, "client", String(args.clientId));
    return requiredRefusal(ctx, body, "engagement", client?.teamId ?? null);
  }
  await changed(ctx, "engagement", String(body.engagementId), String(args.name), `Created the engagement, of type "${type.item.name}".`);
  return json({ engagementId: body.engagementId, code: body.code, name: args.name, type: type.item.name, teamId: body.teamId });
}

// ---------------------------------------------------------------- uploading and organising files

async function uploadFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const content = uploadBytes({ text: args.text, base64: args.base64 });
  if (!content.ok) return errorResult(content.error);
  const bytes = content.bytes;

  let record: Place;
  let recordId: string;
  let folderId: string | null = null;
  let fileName: string;
  let metadata: Row;
  let versionOf: string | null = null;
  if (args.fileId) {
    // A new version keeps its file's name and details, as the Docket folder's saves do.
    const found = await liveLatest(ctx, String(args.fileId));
    if (isResult(found)) return found;
    const latest = found.latest;
    record = latest.record === "client" ? "client" : "engagement";
    recordId = String(latest.recordId);
    fileName = String(latest.fileName);
    versionOf = String(latest.id);
    metadata = {
      documentType: latest.documentType,
      status: latest.status,
      reference: latest.reference ?? null,
      effectiveFrom: latest.effectiveFrom ?? null,
      effectiveTo: latest.effectiveTo ?? null,
      note: latest.note ?? null,
      custom: latest.custom ?? {},
    };
  } else {
    if (args.folderId) {
      const home = await folderHome(ctx, String(args.folderId));
      if (isResult(home)) return home;
      if ((args.clientId && args.clientId !== home.recordId) || (args.engagementId && args.engagementId !== home.recordId)) {
        return errorResult("That folder is on another client or engagement. Give only folderId.");
      }
      record = home.record;
      recordId = home.recordId;
      folderId = String(args.folderId);
    } else {
      record = args.clientId ? "client" : "engagement";
      recordId = String(args.clientId ?? args.engagementId);
    }
    fileName = String(args.name);
    const offered = await allowedDocumentTypes(ctx.serviceClient, record, recordId);
    const category = pickByName(offered.types.map((name) => ({ name })), String(args.category), "document category");
    if (!category.ok) return errorResult(category.error);
    // Final, as a file is filed when nothing else is said.
    metadata = { documentType: category.item.name, status: "Final" };
  }

  const idField = record === "client" ? "clientId" : "engagementId";
  const contentType = uploadKindOf(fileName)?.contentType ?? "";
  const slot = await recordRun(ctx, record, "document_upload_url", { [idField]: recordId, fileName, contentType, sizeBytes: bytes.length }, "start the upload");
  if (isResult(slot)) return slot;
  const placeholder: RecordContext = { serviceClient: ctx.serviceClient, callerId: ctx.callerId, teams: { globalAdmin: false, teamIds: [], adminTeamIds: [] } };
  const bucket = (record === "client" ? clientDocumentConfig(placeholder) : engagementDocumentConfig(placeholder)).bucket;
  const { error: sendError } = await ctx.serviceClient.storage.from(bucket)
    .uploadToSignedUrl(String(slot.path), String(slot.token), new Blob([bytes as Uint8Array<ArrayBuffer>], { type: contentType }), { contentType, upsert: false });
  if (sendError) {
    console.error("mcp upload:", sendError.message);
    return errorResult("Docket's storage didn't take the file just now. Try again in a minute.");
  }
  const filed = await recordRun(ctx, record, "register_document", {
    [idField]: recordId,
    path: slot.path,
    fileName,
    contentType,
    sizeBytes: bytes.length,
    folderId,
    ...(versionOf ? { versionOf } : {}),
    metadata,
  }, "file the upload");
  if (isResult(filed)) return filed;

  // The new version's file, for the link and the log.
  const { data: version, error } = await ctx.serviceClient.from("file_versions").select("id, file_id, version").eq("id", String(filed.id)).maybeSingle();
  if (error) throw error;
  const fileId = String(version?.file_id ?? args.fileId ?? "");
  await changed(ctx, "file", fileId, fileName, versionOf ? `Uploaded version ${version?.version ?? ""}.`.replace(" .", ".") : "Uploaded the file.");
  return json({
    fileId,
    name: fileName,
    version: version?.version ?? null,
    sizeBytes: bytes.length,
    link: fileLink({ record, id: filed.id, recordId, folderId, familyId: fileId }),
  });
}

async function renameFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await liveLatest(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const was = String(found.latest.fileName);
  const body = await documentRun(ctx, handleRenameDocument, { record: found.latest.record, documentId: found.latest.id, fileName: args.name }, "rename the file");
  if (isResult(body)) return body;
  await changed(ctx, "file", String(args.fileId), String(args.name), `Renamed it from "${was}".`);
  return json({ fileId: args.fileId, name: args.name });
}

async function moveFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await liveLatest(ctx, String(args.fileId));
  if (isResult(found)) return found;
  let to: { record: Place; recordId: string };
  if (args.folderId) {
    const home = await folderHome(ctx, String(args.folderId));
    if (isResult(home)) return home;
    if ((args.clientId && args.clientId !== home.recordId) || (args.engagementId && args.engagementId !== home.recordId)) {
      return errorResult("That folder is on another client or engagement. Give only folderId.");
    }
    to = { record: home.record, recordId: home.recordId };
  } else {
    to = { record: args.clientId ? "client" : "engagement", recordId: String(args.clientId ?? args.engagementId) };
  }
  const payload = { record: found.latest.record, documentId: found.latest.id, folderId: args.folderId ?? null, to };
  const body = await documentRun(ctx, handleMoveDocument, payload, "move the file");
  if (isResult(body)) return body;
  const name = String(found.latest.fileName);
  const where = args.folderId ? "into a folder" : `to the ${to.record}'s own files`;
  await changed(ctx, "file", String(args.fileId), name, `Moved it ${where}.`);
  return json({ fileId: args.fileId, name, moved: true });
}

// ---------------------------------------------------------------- boards

/** A board handler's context for the person: a GET for a read, a POST for a change, as the board function has them. */
async function boardContext(ctx: ToolContext, method: "GET" | "POST", payload: Row = {}): Promise<BoardContext | ToolResult> {
  if (!(await boardsEnabled(ctx.serviceClient))) return errorResult(BOARDS_OFF);
  return {
    request: new Request(ctx.request.url, { method, headers: ctx.request.headers }),
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    caller: await callerOf(ctx.serviceClient, ctx.callerId),
    payload,
    history: (event: Omit<AdminEventInput, "actor">) => logAdminEvent(ctx.serviceClient, { actor: ctx.callerId, ...event }),
  };
}

/** The teams whose boards to look through: the one asked for, else the person's (every team for a global admin). */
async function teamsOf(board: BoardContext, teamId: unknown): Promise<string[]> {
  if (typeof teamId === "string") return [teamId];
  if (!board.caller.globalAdmin) return [...board.caller.teamIds];
  const { data, error } = await board.serviceClient.from("teams").select("id").order("name").limit(100);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((t) => String(t.id));
}

const cardOf = (c: Row) => ({
  cardId: c.id,
  code: c.code,
  number: c.number,
  title: c.title,
  board: c.boardName,
  boardId: c.boardId,
  stage: c.columnName,
  status: c.status,
  priority: c.priority,
  due: c.dueDate ?? null,
  people: ((c.assignees ?? []) as Row[]).map((a) => `${a.displayName} (${a.role})`),
  checklist: `${c.checklistDone}/${c.checklistTotal}`,
  comments: c.commentCount,
  link: cardLink(String(c.boardId), String(c.id)),
});

/** One board read across the teams, the cards put together. */
async function cardsAcross(ctx: ToolContext, action: "search_cards" | "my_cards", args: ToolArgs, extra: Record<string, string>): Promise<ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const cards: Row[] = [];
  let truncated = false;
  for (const teamId of await teamsOf(board, args.teamId)) {
    const body = await read(await BOARD_READS[action](board, new URLSearchParams({ teamId, ...extra })), "read the cards");
    if (isResult(body)) return body;
    cards.push(...((body.cards ?? []) as Row[]));
    truncated ||= body.truncated === true;
  }
  return json({ cards: cards.slice(0, 100).map(cardOf), more: truncated || cards.length > 100 });
}

async function searchCards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const result = await cardsAcross(ctx, "search_cards", args, { q: String(args.words) });
  if (!result.isError) await searched(ctx, `Cards: "${args.words}"`);
  return result;
}

async function listBoards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  const boards: Row[] = [];
  for (const teamId of await teamsOf(board, args.teamId)) {
    const body = await read(await BOARD_READS.boards(board, new URLSearchParams({ teamId })), "list the boards");
    if (isResult(body)) return body;
    boards.push(...((body.boards ?? []) as Row[]));
  }
  return json(boards.map((b) => ({ boardId: b.id, code: b.code, name: b.name, teamId: b.teamId, cards: b.cardCount, canEdit: b.canEdit })));
}

/** A card as the person may see it, with its board's stages in order. Read through the card handler, so it is theirs to see. */
async function cardWithStages(ctx: ToolContext, cardId: string): Promise<{ card: Row; stages: { id: string; name: string }[] } | ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  const body = await read(await BOARD_READS.card(board, new URLSearchParams({ id: cardId })), "read the card");
  if (isResult(body)) return body;
  const card = (body.card ?? {}) as Row;
  const { data, error } = await ctx.serviceClient.from("board_columns").select("id, name").eq("board_id", card.boardId).order("pos").order("id");
  if (error) throw error;
  return { card, stages: ((data ?? []) as Row[]).map((c) => ({ id: String(c.id), name: String(c.name) })) };
}

async function getCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await cardWithStages(ctx, String(args.cardId));
  if (isResult(found)) return found;
  const { card, stages } = found;
  // The card was read for the person, so its board and labels may be named.
  const labelIds = (card.labelIds ?? []) as string[];
  const [boardRow, labels] = await Promise.all([
    ctx.serviceClient.from("boards").select("name").eq("id", card.boardId).maybeSingle(),
    labelIds.length ? ctx.serviceClient.from("board_labels").select("name").in("id", labelIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (boardRow.error ?? labels.error) throw boardRow.error ?? labels.error;
  const comments = ((card.comments ?? []) as Row[]).slice(-15);
  return json({
    ...cardOf({ ...card, boardName: boardRow.data?.name ?? "", columnName: stages.find((s) => s.id === card.columnId)?.name ?? "" }),
    stages: stages.map((s) => s.name),
    revision: card.revision,
    labels: ((labels.data ?? []) as Row[]).map((l) => l.name),
    description: card.description ?? "",
    checklist: ((card.checklist ?? []) as Row[]).map((k) => ({ text: k.text, done: k.done, for: k.assigneeName ?? null, due: k.dueDate ?? null })),
    comments: comments.map((c) => ({ by: c.displayName, at: c.createdAtUtc, text: c.body, reply: c.parentId !== null, resolved: !!c.resolvedAtUtc })),
    olderComments: card.moreComments === true || ((card.comments ?? []) as Row[]).length > comments.length,
    createdBy: card.createdByDisplayName ?? null,
    createdAt: card.createdAtUtc ?? null,
    canComment: card.canComment === true,
    canEdit: card.canEdit === true,
  });
}

async function addCardComment(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const board = await boardContext(ctx, "POST", { cardId: args.cardId, body: args.text });
  if (isResult(board)) return board;
  const body = await read(await BOARD_MUTATIONS.add_comment(board), "add the comment");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(args.cardId), "", "Added a comment.");
  return textResult("Comment added.");
}

async function createCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const reading = await boardContext(ctx, "GET");
  if (isResult(reading)) return reading;
  const whole = await read(await BOARD_READS.board(reading, new URLSearchParams({ id: String(args.boardId) })), "read the board");
  if (isResult(whole)) return whole;
  const columns = (((whole.board ?? {}) as Row).columns ?? []) as Row[];
  const stage = args.stage ? pickByName(columns.map((c) => ({ id: String(c.id), name: String(c.name) })), String(args.stage), "stage on this board") : null;
  if (stage && !stage.ok) return errorResult(stage.error);
  const column = stage?.ok ? stage.item : columns[0] ? { id: String(columns[0].id), name: String(columns[0].name) } : null;
  if (!column) return errorResult("This board has no stages. Add one in Docket first.");
  const board = await boardContext(ctx, "POST", { boardId: args.boardId, columnId: column.id, title: args.title, description: args.description ?? "" });
  if (isResult(board)) return board;
  const body = await read(await BOARD_MUTATIONS.create_card(board), "add the card");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(body.id), String(args.title), `Created the card in "${column.name}".`);
  return json({ cardId: body.id, code: body.code, stage: column.name, link: cardLink(String(args.boardId), String(body.id)) });
}

/** People's emails, by id. Read for people already known to be on the board or the card. */
async function withEmails(ctx: ToolContext, people: { id: string; name: string }[]): Promise<Person[]> {
  if (people.length === 0) return [];
  const { data, error } = await ctx.serviceClient.from("profiles").select("id, email").in("id", people.map((p) => p.id));
  if (error) throw error;
  const emails = new Map(((data ?? []) as Row[]).map((p) => [String(p.id), String(p.email ?? "")]));
  return people.map((p) => ({ ...p, email: emails.get(p.id) ?? "" }));
}

async function updateCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await cardWithStages(ctx, String(args.cardId));
  if (isResult(found)) return found;
  const { card, stages } = found;
  const payload: Row = { id: args.cardId, revision: args.revision };
  const said: string[] = [];
  if (args.title !== undefined) {
    payload.title = args.title;
    said.push("title");
  }
  if (args.description !== undefined) {
    payload.description = args.description;
    said.push("description");
  }
  if (args.priority !== undefined) {
    payload.priority = args.priority;
    said.push(`priority to ${args.priority}`);
  }
  if (args.status !== undefined) {
    payload.status = args.status;
    said.push(`status to ${String(args.status).replace("_", " ")}`);
  }
  if (args.dueDate !== undefined) {
    payload.dueDate = args.dueDate === "none" ? null : args.dueDate;
    said.push(args.dueDate === "none" ? "cleared the due date" : `due date to ${args.dueDate}`);
  }
  if (args.stage !== undefined) {
    const stage = pickByName(stages, String(args.stage), "stage on this board");
    if (!stage.ok) return errorResult(stage.error);
    payload.columnId = stage.item.id;
    said.push(`moved to "${stage.item.name}"`);
  }
  if (args.assign !== undefined || args.unassign !== undefined) {
    const current = ((card.assignees ?? []) as Row[]).map((a) => ({ id: String(a.id), name: String(a.displayName ?? ""), role: String(a.role ?? "responsible") }));
    let joining: string[] = [];
    if (args.assign) {
      const board = await boardContext(ctx, "GET");
      if (isResult(board)) return board;
      // Who can see the board, as the card handler checks it, without the sign-in times the app's list adds.
      const loaded = await loadBoard(board, card.boardId, "view");
      if (loaded instanceof Response) {
        const refused = await read(loaded, "read the board");
        return isResult(refused) ? refused : errorResult("Board not found.");
      }
      const seeing = await boardPeople(ctx.serviceClient, loaded);
      const people = await withEmails(ctx, [...seeing].map(([id, name]) => ({ id, name })));
      const matched = matchPeople(people, args.assign as string[], "the people who can see this board");
      if (!matched.ok) return errorResult(matched.error);
      joining = matched.ids.filter((id) => !current.some((c) => c.id === id));
    }
    let leaving: string[] = [];
    if (args.unassign) {
      const matched = matchPeople(await withEmails(ctx, current), args.unassign as string[], "the people on this card");
      if (!matched.ok) return errorResult(matched.error);
      leaving = matched.ids;
    }
    // The people whole, as the app sends them: everyone staying keeps their part, the new ones are responsible.
    payload.assignees = [...current.filter((c) => !leaving.includes(c.id)).map((c) => ({ id: c.id, role: c.role })), ...joining.map((id) => ({ id }))];
    if (joining.length) said.push(`put ${joining.length} ${joining.length === 1 ? "person" : "people"} on it`);
    if (leaving.length) said.push(`took ${leaving.length} ${leaving.length === 1 ? "person" : "people"} off it`);
  }
  const board = await boardContext(ctx, "POST", payload);
  if (isResult(board)) return board;
  const body = await read(await BOARD_MUTATIONS.update_card(board), "save the card");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(args.cardId), String(args.title ?? card.title ?? ""), `Changed the card: ${said.join(", ")}.`);
  return json({ cardId: args.cardId, saved: true, link: cardLink(String(card.boardId), String(args.cardId)) });
}

async function createBoard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  // The team is the client's or engagement's when one is given; the handler checks the person sees it.
  let teamId: string | ToolResult | null = args.teamId ? String(args.teamId) : null;
  if (!teamId && (args.engagementId || args.clientId)) {
    const { data, error } = args.engagementId
      ? await ctx.serviceClient.from("engagements").select("team_id").eq("id", String(args.engagementId)).maybeSingle()
      : await ctx.serviceClient.from("clients").select("team_id").eq("id", String(args.clientId)).maybeSingle();
    if (error) throw error;
    if (!data) return errorResult(args.engagementId ? "Engagement not found." : "Client not found.");
    teamId = String(data.team_id);
  }
  teamId ??= await onlyTeam(ctx);
  if (isResult(teamId)) return teamId;
  const board = await boardContext(ctx, "POST", { teamId, name: args.name, clientId: args.clientId ?? null, engagementId: args.engagementId ?? null });
  if (isResult(board)) return board;
  const body = await read(await BOARD_MUTATIONS.create_board(board), "add the board");
  if (isResult(body)) return body;
  const boardId = String(body.id ?? body.boardId ?? "");
  await changed(ctx, "board", boardId, String(args.name), "Created the board.");
  return json({ boardId, code: body.code ?? null, name: args.name, teamId });
}

// ---------------------------------------------------------------- running one

const RUNS: Record<string, (ctx: ToolContext, args: ToolArgs) => Promise<ToolResult>> = {
  search_files: searchFiles,
  get_file: getFile,
  read_file: readFile,
  upload_file: uploadFile,
  rename_file: renameFile,
  move_file: moveFile,
  list_clients: listClients,
  list_engagements: listEngagements,
  list_folders: listFolders,
  create_folder: createFolder,
  create_client: createClient,
  create_engagement: createEngagement,
  list_boards: listBoards,
  search_cards: searchCards,
  get_card: getCard,
  my_cards: (ctx, args) => cardsAcross(ctx, "my_cards", args, {}),
  add_card_comment: addCardComment,
  create_card: createCard,
  update_card: updateCard,
  create_board: createBoard,
};

/** Runs one tool the caller was offered. Anything unexpected is logged and said plainly, never in detail. */
export async function runTool(ctx: ToolContext, name: string, raw: Record<string, unknown>): Promise<ToolResult> {
  const parsed = parseToolArgs(name, raw);
  if (!parsed.ok) return errorResult(parsed.error);
  // Changes take a token from a bucket of their own, as the functions' changes do.
  if (changesSomething(name) && !(await takeRateLimitToken(ctx.serviceClient, `assistant:${ctx.callerId}`, 20, 0.5))) return TOO_MANY;
  try {
    return await RUNS[name](ctx, parsed.args);
  } catch (error) {
    console.error(`mcp ${name}:`, error instanceof Error ? error.message : JSON.stringify(error));
    return errorResult(`Docket ran into a problem running ${name}. Try again in a minute; if it keeps happening, do it in Docket instead.`);
  }
}
