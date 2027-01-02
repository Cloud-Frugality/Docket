// Uploads to a client's or engagement's files, for the record functions.
//
// The bytes never pass through the function: upload_url mints a signed upload
// URL after the checks, the browser uploads straight to storage, then register
// writes the row. The buckets enforce size and type limits themselves; the
// checks here are for friendly messages.
import { fileAnswerScope, takenAnswer } from "./form-field-sets.ts";
import { internalError, jsonResponse } from "./http.ts";
import { isUuid } from "./validation.ts";
import { documentStoragePath, validateDocument } from "./documents.ts";
import { storedUploadRules, type UploadRules } from "./upload-rules.ts";
import { inspectFile, parseChecksOff } from "./file-inspection.ts";
import {
  legacyMetadata,
  MAX_BULK_FILES,
  parseDocumentMetadata,
  SAME_FILE_NAME,
  type AllowedTypes,
} from "./document-rules.ts";
import { allowedDocumentTypes } from "./document-categories.ts";
import { loadOrgLocale, switchedOffError } from "./organisation-locale.ts";
import type { ServiceClient } from "./service-client.ts";
import { placeFor } from "./document-access-load.ts";
import { logDocumentEvent } from "./document-events-log.ts";
import { countDownload, storageRefusal } from "./storage-use.ts";
import { checkOutRefusal, liveCheckout } from "./document-checkout.ts";
import { queueJob } from "./job-store.ts";
import {
  clashOf,
  familyColumn,
  fileEditRefusal,
  fileNameTaken,
  readCheckout,
  readDocument,
  recordTeamId,
  type DocumentEntityConfig,
  type DocumentHandlerContext,
} from "./document-handlers.ts";

/**
 * The kinds of file and the size the organisation allows, and the checks on
 * an upload it has switched off. Read on each upload, so a change takes hold
 * at once.
 */
async function uploadRules(serviceClient: ServiceClient): Promise<UploadRules & { checksOff: string[] }> {
  const { data, error } = await serviceClient
    .from("organisations").select("upload_types, upload_max_mb, upload_checks_off").order("created_at").limit(1).maybeSingle();
  if (error) throw error;
  return { ...storedUploadRules(data?.upload_types, data?.upload_max_mb), checksOff: parseChecksOff(data?.upload_checks_off) ?? [] };
}

/** POST { entityId, fileName, contentType, sizeBytes }: validates, then mints
 *  a signed upload URL so the bytes go straight to storage. */
export async function handleDocumentUploadUrl(
  ctx: DocumentHandlerContext,
  cfg: DocumentEntityConfig,
  request: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const entityId = typeof payload.entityId === "string" ? payload.entityId.trim() : "";
  const fileName = typeof payload.fileName === "string" ? payload.fileName.trim() : "";
  const contentType = typeof payload.contentType === "string" ? payload.contentType.trim() : "";
  const sizeBytes = Number(payload.sizeBytes ?? 0);

  if (!isUuid(entityId)) {
    return jsonResponse({ error: "Invalid entityId." }, request, 400);
  }

  const invalid = validateDocument({ fileName, contentType, sizeBytes }, await uploadRules(ctx.serviceClient));
  if (invalid) return jsonResponse({ error: invalid }, request, 400);

  const denied = await cfg.checkAccess(entityId, "write");
  if (denied) return jsonResponse({ error: denied.error }, request, denied.status);

  // Asked before anything is sent, so a full organisation isn't kept waiting on an upload it can't file.
  if (cfg.record !== "feature_request") {
    const full = await storageRefusal(ctx.serviceClient, sizeBytes);
    if (full) return jsonResponse(full, request, 409);
  }

  const path = documentStoragePath(entityId, crypto.randomUUID(), fileName);
  const held = await grantUploads(ctx, [path]);
  if (held) return jsonResponse({ error: held }, request, held === TOO_MANY_UPLOADS ? 409 : 500);
  const { data: signed, error: signError } = await ctx.serviceClient
    .storage
    .from(cfg.bucket)
    .createSignedUploadUrl(path);

  if (signError || !signed?.token) {
    return internalError(request, signError, `sign ${cfg.entityLabel} document upload`);
  }

  return jsonResponse({ path, token: signed.token }, request);
}

/** How many upload addresses one person may hold that have not been filed yet. */
export const MAX_UPLOADS_WAITING = 300;
const TOO_MANY_UPLOADS = "You have too many uploads that were never finished. Try again tomorrow, or ask an administrator.";

/**
 * Notes the upload addresses about to be handed to the caller, so only they
 * can file what is sent to them, and so one person can't collect addresses
 * without end. Gives back why not, or null when they are noted.
 */
async function grantUploads(ctx: DocumentHandlerContext, paths: string[]): Promise<string | null> {
  if (paths.length === 0) return null;
  const { data, error } = await ctx.serviceClient.rpc("grant_uploads", { p_owner: ctx.callerId, p_paths: paths, p_cap: MAX_UPLOADS_WAITING });
  if (error) {
    console.error("grant uploads:", error.message ?? error);
    return "An unexpected error occurred. Please try again.";
  }
  return data === true ? null : TOO_MANY_UPLOADS;
}

/** Which of these upload addresses were given to the caller and are still to be filed. Nothing is taken. */
async function heldUploads(ctx: DocumentHandlerContext, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const { data, error } = await ctx.serviceClient.from("upload_grants").select("path").eq("owner", ctx.callerId).in("path", paths);
  if (error) throw error;
  return new Set((data ?? []).map((row: { path: unknown }) => String(row.path)));
}

/**
 * Throws away an upload that is not going to be filed: its address is taken
 * first, and only whoever takes it removes what was sent there, so the same
 * request sent twice can't delete a file the other one just filed.
 */
async function dropUpload(ctx: DocumentHandlerContext, bucket: string, path: string): Promise<void> {
  try {
    if ((await claimUploads(ctx, [path])).has(path)) await ctx.serviceClient.storage.from(bucket).remove([path]);
  } catch (error) {
    // Left behind, it is cleared by the nightly sweep.
    console.error("drop upload:", (error as { message?: string }).message ?? error);
  }
}

/** Takes the caller's own upload addresses out of the note, giving back the ones that were theirs. Each is good once. */
async function claimUploads(ctx: DocumentHandlerContext, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const { data, error } = await ctx.serviceClient.from("upload_grants").delete().eq("owner", ctx.callerId).in("path", paths).select("path");
  if (error) throw error;
  return new Set((data ?? []).map((row: { path: unknown }) => String(row.path)));
}

/** What a bulk filing reads once for all its files: the upload rules, the
 *  record's categories and which of the uploads were the caller's to file. It
 *  has also asked whether the caller may add to the record. */
interface BulkFiling {
  rules: UploadRules & { checksOff: string[] };
  allowed: AllowedTypes;
  granted: Set<string>;
}

/** POST { entityId, path, fileName, contentType, sizeBytes, metadata,
 *  versionOf? }: after the browser's upload, check the object landed and write
 *  the row. `versionOf` names any version of a file on the same record; the
 *  upload becomes its next version. With `bulk` it is one file of many: it is
 *  filed without being opened, as still to be checked, and the worker checks
 *  it afterwards. */
export async function handleRegisterDocument(
  ctx: DocumentHandlerContext,
  cfg: DocumentEntityConfig,
  request: Request,
  payload: Record<string, unknown>,
  bulk: BulkFiling | null = null,
): Promise<Response> {
  const { serviceClient, callerId } = ctx;
  const entityId = typeof payload.entityId === "string" ? payload.entityId.trim() : "";
  const path = typeof payload.path === "string" ? payload.path.trim() : "";
  const fileName = typeof payload.fileName === "string" ? payload.fileName.trim() : "";
  const contentType = typeof payload.contentType === "string" ? payload.contentType.trim() : "";
  const claimedSize = Number(payload.sizeBytes ?? 0);
  const versionOf = typeof payload.versionOf === "string" ? payload.versionOf.trim() : "";

  if (!isUuid(entityId)) {
    return jsonResponse({ error: "Invalid entityId." }, request, 400);
  }
  // The path must sit in this entity's folder, so a register call can't claim an
  // object uploaded for another record.
  if (!path.startsWith(`${entityId}/`) || path.includes("..")) {
    return jsonResponse({ error: "That upload does not belong to this record." }, request, 400);
  }
  if (versionOf && !isUuid(versionOf)) {
    return jsonResponse({ error: "Invalid versionOf." }, request, 400);
  }

  const rules = bulk?.rules ?? await uploadRules(serviceClient);
  const invalid = validateDocument({ fileName, contentType, sizeBytes: claimedSize }, rules);
  if (invalid) return jsonResponse({ error: invalid }, request, 400);

  // A bulk filing has asked this once already, for the record all its files go to.
  if (!bulk) {
    const denied = await cfg.checkAccess(entityId, "write");
    if (denied) return jsonResponse({ error: denied.error }, request, denied.status);
  }

  // Only the person the upload address was given to may file what was sent to it. It is taken just
  // before the file is filed, so a request refused for something that can be put right can be sent again.
  let granted: Set<string>;
  try {
    granted = bulk?.granted ?? await heldUploads(ctx, [path]);
  } catch (grantError) {
    return internalError(request, grantError, "read upload grant");
  }
  if (!granted.has(path)) return jsonResponse({ error: "That upload does not belong to this record." }, request, 400);

  // A path that is already a file's is that file, not a new upload. Refused here,
  // before any of the clean-ups below could delete what it holds.
  const { data: claimed, error: claimedError } = await serviceClient.from(cfg.table).select("id").eq("storage_path", path).limit(1).maybeSingle();
  if (claimedError) return internalError(request, claimedError, `read ${cfg.entityLabel} document`);
  if (claimed) return jsonResponse({ error: "That upload does not belong to this record." }, request, 400);

  // A new file can go straight into a folder of its record. A new version
  // stays where the file already is.
  let folderId: string | null = null;
  if (payload.folderId && !versionOf && (cfg.record === "client" || cfg.record === "engagement")) {
    const named = typeof payload.folderId === "string" ? payload.folderId : "";
    if (!isUuid(named)) return jsonResponse({ error: "Invalid folder." }, request, 400);
    const off = switchedOffError(await loadOrgLocale(serviceClient), { client: false, engagement: false, folder: true });
    if (off) return jsonResponse({ error: off }, request, 400);
    let place;
    try {
      place = await placeFor(serviceClient, callerId, "folder", named);
    } catch (folderError) {
      return internalError(request, folderError, "read folder");
    }
    // A folder the caller doesn't see reads as not there.
    if (!place || !place.seen || place.recordId !== entityId) return jsonResponse({ error: "That folder is not on this record." }, request, 400);
    if (!place.canEdit) return jsonResponse({ error: "You can't add files to that folder." }, request, 403);
    folderId = named;
  }

  // A new version joins the family of the file it replaces, one above that
  // family's highest version (removed versions included, so a number is never
  // reused). It must be a file on this record.
  let family: { familyId: string; version: number } | null = null;
  // The caller has this file checked out, so their new version checks it back in.
  let heldOut = false;
  // The category the replaced file has, which its new version may keep even if it has since been switched off.
  let keep: string | null = null;
  if (versionOf) {
    const { doc: source, error: sourceError } = await readDocument(ctx, cfg, versionOf);
    if (sourceError) return internalError(request, sourceError, `read ${cfg.entityLabel} document`);
    if (!source || String(source[cfg.idColumn]) !== entityId) {
      return jsonResponse({ error: "The file this replaces is not on this record." }, request, 400);
    }
    const viewOnly = await fileEditRefusal(ctx, cfg, source);
    if (viewOnly) return jsonResponse({ error: viewOnly.error }, request, viewOnly.status);
    // Someone else has said they are editing it, so a version now would go over their work.
    if (cfg.record !== "feature_request") {
      try {
        const live = liveCheckout(await readCheckout(serviceClient, source.family_id), new Date());
        if (live) {
          const { timeZone, dateFormat } = await loadOrgLocale(serviceClient);
          const busy = checkOutRefusal(callerId, live, timeZone, dateFormat);
          if (busy) return jsonResponse({ error: busy }, request, 409);
          heldOut = true;
        }
      } catch (checkoutError) {
        return internalError(request, checkoutError, "read check-out");
      }
    }
    // A new version sits where its family does (the database holds to that too).
    folderId = typeof source.folder_id === "string" ? source.folder_id : null;
    keep = typeof source.document_type === "string" ? source.document_type : null;
    const { data: top, error: topError } = await serviceClient
      .from(cfg.table)
      .select("version")
      .eq(familyColumn(cfg), source.family_id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (topError) return internalError(request, topError, `read ${cfg.entityLabel} document versions`);
    family = { familyId: source.family_id, version: Number(top?.version ?? source.version) + 1 };
  }

  // No details sent: Other and Final, checked like any others, so a record that doesn't offer Other or a
  // category with a required field is not got round by leaving them out.
  let metadata;
  let allowed: Awaited<ReturnType<typeof allowedDocumentTypes>>;
  try {
    allowed = keep !== null || !bulk ? await allowedDocumentTypes(serviceClient, cfg.record, entityId, keep) : bulk.allowed;
    const sent = payload.metadata === undefined
      ? { documentType: legacyMetadata().documentType, status: legacyMetadata().status }
      : payload.metadata && typeof payload.metadata === "object" ? payload.metadata as Record<string, unknown> : {};
    metadata = parseDocumentMetadata(allowed, sent);
  } catch (typesError) {
    return internalError(request, typesError, "read document categories");
  }
  if (!metadata.ok) return jsonResponse({ error: metadata.error }, request, 400);
  // An answer to a unique field that another file already has is refused; a new version may keep its file's own.
  if (cfg.record !== "feature_request") {
    try {
      const scope = await fileAnswerScope(serviceClient, await recordTeamId(serviceClient, cfg.record, entityId), allowed.ids?.[metadata.value.documentType] ?? null);
      const taken = await takenAnswer(serviceClient, "file", allowed.fields?.[metadata.value.documentType] ?? [], metadata.value.custom, family?.familyId ?? null, scope);
      if (taken) return jsonResponse({ error: taken }, request, 400);
    } catch (uniqueError) {
      return internalError(request, uniqueError, "check unique answers");
    }
  }

  // A new file needs a name nothing else here has; a new version keeps its family's place.
  if (!family && cfg.record !== "feature_request") {
    try {
      if (await fileNameTaken(serviceClient, cfg, entityId, folderId, fileName, null)) {
        // The upload has landed already; it isn't kept.
        await dropUpload(ctx, cfg.bucket, path);
        return jsonResponse({ error: SAME_FILE_NAME }, request, 409);
      }
    } catch (nameError) {
      return internalError(request, nameError, `check ${cfg.entityLabel} document name`);
    }
  }

  // Confirm the object landed, and take the size from storage rather than the
  // caller where we can (the bucket limit already bounded the upload).
  const objectName = path.slice(entityId.length + 1);
  const { data: listed, error: listError } = await serviceClient
    .storage
    .from(cfg.bucket)
    .list(entityId, { search: objectName });
  if (listError) return internalError(request, listError, `stat ${cfg.entityLabel} document`);
  const object = (listed ?? []).find((o: { name?: string }) => o?.name === objectName);
  if (!object) {
    return jsonResponse({ error: "That file has not finished uploading. Try again." }, request, 400);
  }
  // What actually arrived is opened and checked before it is filed: it has to
  // be the kind its name says, with nothing in it that runs. The organisation
  // can switch each check off. One of a bulk filing is checked afterwards.
  if (!bulk) {
    const { data: stored, error: readError } = await serviceClient.storage.from(cfg.bucket).download(path);
    if (readError || !stored) return internalError(request, readError, `read ${cfg.entityLabel} document`);
    // Reading it back is a download Supabase bills like any other.
    await countDownload(serviceClient, "check", stored.size);
    const refusal = await inspectFile(new Uint8Array(await stored.arrayBuffer()), fileName, rules.checksOff);
    if (refusal) {
      await dropUpload(ctx, cfg.bucket, path);
      console.warn("upload refused on inspection", cfg.record, entityId, callerId, refusal);
      return jsonResponse({ error: refusal }, request, 400);
    }
  }

  const storedSize = Number(
    (object as { metadata?: { size?: unknown; contentLength?: unknown } }).metadata?.size ??
      (object as { metadata?: { size?: unknown; contentLength?: unknown } }).metadata?.contentLength ??
      claimedSize,
  );

  // Asked again with what really arrived, as the size sent for the address is only the caller's word.
  if (cfg.record !== "feature_request") {
    const full = await storageRefusal(serviceClient, storedSize);
    if (full) {
      await dropUpload(ctx, cfg.bucket, path);
      return jsonResponse(full, request, 409);
    }
  }

  // Now the address is used up: whoever takes it files the upload, and nobody files it twice.
  try {
    if (!(await claimUploads(ctx, [path])).has(path)) return jsonResponse({ error: "That upload does not belong to this record." }, request, 400);
  } catch (grantError) {
    return internalError(request, grantError, "take upload grant");
  }

  const m = metadata.value;
  const version = {
    file_name: fileName,
    content_type: contentType,
    size_bytes: storedSize,
    storage_path: path,
    uploaded_by: callerId,
    document_type: m.documentType,
    status: m.status,
    reference: m.reference,
    effective_from: m.effectiveFrom,
    effective_to: m.effectiveTo,
    note: m.note,
  };
  // A client's or engagement's file and its version are filed together, the number worked out there.
  const { data: inserted, error: insertError } = cfg.record === "feature_request"
    ? await serviceClient
      .from(cfg.table)
      .insert({ [cfg.idColumn]: entityId, ...version, ...(family ? { family_id: family.familyId, version: family.version } : {}) })
      .select("id, family_id")
      .single()
    : await serviceClient.rpc("insert_document", {
      p_record: cfg.record,
      p_record_id: entityId,
      p_folder: folderId,
      p_family: family?.familyId ?? null,
      p_row: { ...version, custom: m.custom, ...(bulk ? { inspection: "pending" } : {}) },
    });

  if (insertError || !inserted?.id) {
    // Don't leave the object orphaned in the bucket if its row never landed.
    await serviceClient.storage.from(cfg.bucket).remove([path]);
    // A name already live here: another file filed at the same moment, or a version that renames it.
    if (clashOf(insertError) === "name") return jsonResponse({ error: SAME_FILE_NAME }, request, 409);
    // Two new versions of one file at once: the (file, version) key refuses
    // the second rather than numbering both the same.
    if (clashOf(insertError) === "version") {
      return jsonResponse({ error: "Someone else added a version of this file just now. Try again." }, request, 409);
    }
    // Its category was renamed or deleted between the check and now.
    if (String((insertError as { message?: string } | null)?.message ?? "").includes("Unknown document category")) {
      return jsonResponse({ error: "That document category no longer exists. Choose another and try again." }, request, 400);
    }
    return internalError(request, insertError, `${cfg.entityLabel} document insert`);
  }
  await logDocumentEvent(
    serviceClient,
    { record: cfg.record, id: inserted.id, family_id: inserted.family_id, file_name: fileName },
    family ? "version_added" : "uploaded",
    callerId,
    family ? `Version ${family.version}` : null,
  );
  if (family && heldOut) {
    const { error: checkInError } = await serviceClient.from("document_checkouts").delete().eq("family_id", family.familyId);
    // The version is filed either way; a check-out left behind lapses on its own.
    if (checkInError) console.error("check in after a new version:", checkInError.message);
    else await logDocumentEvent(serviceClient, { record: cfg.record, id: inserted.id, family_id: inserted.family_id, file_name: fileName }, "checked_in", callerId, "With a new version");
  }

  return jsonResponse({ message: "Document attached.", id: inserted.id }, request);
}

/** The files a bulk request names, or the response that refuses the request. */
function bulkFiles(request: Request, payload: Record<string, unknown>): Record<string, unknown>[] | Response {
  const files = Array.isArray(payload.files) ? payload.files : [];
  if (files.length === 0) return jsonResponse({ error: "Name at least one file." }, request, 400);
  if (files.length > MAX_BULK_FILES) {
    return jsonResponse({ error: `That is too many files at once. Send ${MAX_BULK_FILES} or fewer.` }, request, 400);
  }
  return files.map((f) => (f && typeof f === "object" ? f as Record<string, unknown> : {}));
}

/**
 * POST { entityId, files: [{ fileName, contentType, sizeBytes }] }: signed
 * upload URLs for up to 100 files at once, each checked as a single one is.
 * A file that is refused doesn't stop the rest.
 */
export async function handleDocumentUploadUrls(
  ctx: DocumentHandlerContext,
  cfg: DocumentEntityConfig,
  request: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const entityId = typeof payload.entityId === "string" ? payload.entityId.trim() : "";
  if (!isUuid(entityId)) return jsonResponse({ error: "Invalid entityId." }, request, 400);
  const files = bulkFiles(request, payload);
  if (files instanceof Response) return files;
  const denied = await cfg.checkAccess(entityId, "write");
  if (denied) return jsonResponse({ error: denied.error }, request, denied.status);
  const rules = await uploadRules(ctx.serviceClient);

  // Every file's path is settled first, so the addresses are noted in one go before any is made.
  const planned = files.map((file) => {
    const fileName = typeof file.fileName === "string" ? file.fileName.trim() : "";
    const contentType = typeof file.contentType === "string" ? file.contentType.trim() : "";
    const invalid = validateDocument({ fileName, contentType, sizeBytes: Number(file.sizeBytes ?? 0) }, rules);
    return { fileName, invalid, path: invalid ? "" : documentStoragePath(entityId, crypto.randomUUID(), fileName) };
  });
  const adding = files.reduce((sum, file, i) => sum + (planned[i].invalid ? 0 : Math.max(0, Number(file.sizeBytes ?? 0) || 0)), 0);
  const full = await storageRefusal(ctx.serviceClient, adding);
  if (full) return jsonResponse(full, request, 409);
  const held = await grantUploads(ctx, planned.filter((p) => !p.invalid).map((p) => p.path));
  if (held) return jsonResponse({ error: held }, request, held === TOO_MANY_UPLOADS ? 409 : 500);

  const uploads = await Promise.all(planned.map(async ({ fileName, invalid, path }) => {
    if (invalid) return { fileName, ok: false as const, error: invalid };
    const { data: signed, error } = await ctx.serviceClient.storage.from(cfg.bucket).createSignedUploadUrl(path);
    if (error || !signed?.token) {
      console.error(`sign ${cfg.entityLabel} document upload:`, error?.message ?? error);
      return { fileName, ok: false as const, error: "An unexpected error occurred. Please try again." };
    }
    return { fileName, ok: true as const, path, token: signed.token };
  }));
  const done = uploads.filter((u) => u.ok).length;
  return jsonResponse({ uploads, done, failed: uploads.length - done }, request);
}

/**
 * POST { entityId, files: [{ path, fileName, contentType, sizeBytes, metadata,
 * folderId?, versionOf? }] }: file up to 100 uploads in one request. Each goes
 * through the single register's checks, except that it is not opened here: it
 * is filed as still to be checked and a job checks them all afterwards. A file
 * that is refused doesn't stop the rest.
 */
export async function handleRegisterDocuments(
  ctx: DocumentHandlerContext,
  cfg: DocumentEntityConfig,
  request: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const { serviceClient, callerId } = ctx;
  const entityId = typeof payload.entityId === "string" ? payload.entityId.trim() : "";
  if (!isUuid(entityId)) return jsonResponse({ error: "Invalid entityId." }, request, 400);
  const files = bulkFiles(request, payload);
  if (files instanceof Response) return files;
  const denied = await cfg.checkAccess(entityId, "write");
  if (denied) return jsonResponse({ error: denied.error }, request, denied.status);
  let granted: Set<string>;
  try {
    granted = await heldUploads(ctx, files.map((file) => (typeof file.path === "string" ? file.path.trim() : "")).filter((p) => p !== ""));
  } catch (grantError) {
    return internalError(request, grantError, "read upload grants");
  }
  let bulk: BulkFiling;
  try {
    bulk = {
      rules: await uploadRules(serviceClient),
      allowed: await allowedDocumentTypes(serviceClient, cfg.record, entityId),
      granted,
    };
  } catch (rulesError) {
    return internalError(request, rulesError, "read upload rules");
  }

  const results: ({ path: string; ok: true; id: string } | { path: string; ok: false; error: string })[] = [];
  // One at a time, so two files of one name can't both pass the name check.
  for (const file of files) {
    const path = typeof file.path === "string" ? file.path.trim() : "";
    let response: Response;
    try {
      response = await handleRegisterDocument(ctx, cfg, request, { ...file, entityId }, bulk);
    } catch (error) {
      response = internalError(request, error, `bulk ${cfg.entityLabel} document`);
    }
    const body = await response.json().catch(() => null);
    results.push(response.ok && typeof body?.id === "string"
      ? { path, ok: true, id: body.id }
      : { path, ok: false, error: typeof body?.error === "string" ? body.error : "An unexpected error occurred. Please try again." });
  }

  // The files are filed; now their contents are checked, in the background.
  const filed = results.filter((r) => r.ok).map((r) => (r as { id: string }).id);
  let jobId: string | null = null;
  if (filed.length > 0) {
    const { data: place } = await serviceClient
      .from(cfg.record === "client" ? "clients" : "engagements").select("name, team_id").eq("id", entityId).maybeSingle();
    try {
      jobId = await queueJob(serviceClient, {
        kind: "inspect_uploads",
        teamId: typeof place?.team_id === "string" ? place.team_id : null,
        createdBy: callerId,
        payload: { record: cfg.record, name: place?.name ?? null, versionIds: filed },
        total: filed.length,
      });
    } catch (queueError) {
      // They stay marked as still to be checked, which nobody can open: say so rather than pretend.
      return internalError(request, queueError, "queue upload checks");
    }
  }
  return jsonResponse({ results, done: filed.length, failed: results.length - filed.length, jobId }, request);
}
