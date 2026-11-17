import { withAuthorizedCaller } from "../_shared/serve.ts";
import type { ServiceClient } from "../_shared/service-client.ts";
import { internalError, jsonResponse } from "../_shared/http.ts";
import { LEVEL_ALL, LEVEL_OWN, requirePermission } from "../_shared/permissions.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { isUuid } from "../_shared/validation.ts";
import { selectAllRows } from "../_shared/paging.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { appToday } from "../_shared/app-date.ts";
import { loadOrgLocale } from "../_shared/organisation-locale.ts";
import { updateDocumentMetadata } from "../_shared/document-handlers.ts";
import { BINDING_DOCUMENT_TYPES, DOCUMENT_STATUSES, type DocumentRecord } from "../_shared/document-rules.ts";

/**
 * The Documents page: every engagement and client file in one place, so a
 * contract can be found without knowing its record, and you can see what's in
 * force. Read opens the page (at Own, the files you uploaded); write changes a
 * file's details. Uploading, versions and removing stay on the file's record.
 * Reads page through the document_register view, filtered and counted at the
 * query.
 */

// The two records the register covers. Feature request files are product
// feedback and stay out of it.
const REGISTER: Record<string, {
  table: string;
  idColumn: string;
  bucket: string;
  record: DocumentRecord;
  entityLabel: string;
}> = {
  engagement: {
    table: "engagement_documents",
    idColumn: "engagement_id",
    bucket: "engagement-documents",
    record: "engagement",
    entityLabel: "engagement",
  },
  client: {
    table: "client_documents",
    idColumn: "client_id",
    bucket: "client-documents",
    record: "client",
    entityLabel: "client",
  },
};

const ENTITY = "Documents";
const MAX_PAGE = 200;
const EXPIRING_DAYS = 60;

const REGISTER_COLUMNS =
  "id, record, record_id, record_name, client_id, client_name, work_type, record_archived_at, file_name, content_type, size_bytes, uploaded_by, created_at, document_type, status, reference, effective_from, effective_to, note, family_id, version, version_count, updated_at, updated_by, archived_at";

const list = (params: URLSearchParams, name: string) =>
  (params.get(name) ?? "").split(",").map((v) => v.trim()).filter(Boolean);

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// deno-lint-ignore no-explicit-any
function applyFilters(query: any, params: URLSearchParams, ownUploader: string | null, today: string) {
  let q = query.eq("is_latest", true);
  if (ownUploader) q = q.eq("uploaded_by", ownUploader);

  const records = list(params, "records").filter((r) => r in REGISTER);
  if (records.length) q = q.in("record", records);
  const types = list(params, "types");
  if (types.length) q = q.in("document_type", types);
  const statuses = list(params, "statuses").filter((s) => (DOCUMENT_STATUSES as readonly string[]).includes(s));
  if (statuses.length) q = q.in("status", statuses);
  const clientIds = list(params, "clientIds").filter(isUuid);
  if (clientIds.length) q = q.in("client_id", clientIds);
  const workTypes = list(params, "workTypes");
  if (workTypes.length) q = q.in("work_type", workTypes);

  // Free text over the name, the reference and whose it is. PostgREST's or()
  // syntax gives commas, brackets and quotes meaning, so they're dropped.
  const search = (params.get("search") ?? "").replace(/[,()"'\\*%:]/g, " ").trim().slice(0, 100);
  if (search) {
    const like = `*${search}*`;
    q = q.or(
      `file_name.ilike.${like},reference.ilike.${like},record_name.ilike.${like},client_name.ilike.${like},note.ilike.${like}`,
    );
  }

  // In force: signed binding paper whose window covers today. Expiring is the
  // same but ending within 60 days; expired has ended.
  const effective = params.get("effective") ?? "";
  if (effective) {
    q = q.eq("status", "Signed").in("document_type", BINDING_DOCUMENT_TYPES as string[]);
    if (effective === "in_force") {
      q = q.or(`effective_from.is.null,effective_from.lte.${today}`).or(`effective_to.is.null,effective_to.gte.${today}`);
    } else if (effective === "expiring") {
      q = q.gte("effective_to", today).lte("effective_to", addDays(today, EXPIRING_DAYS));
    } else if (effective === "expired") {
      q = q.lt("effective_to", today);
    }
  }
  return q;
}

async function namesFor(serviceClient: ServiceClient, rows: Array<Record<string, unknown>>) {
  const ids = new Set<string>();
  for (const row of rows) {
    if (typeof row.uploaded_by === "string") ids.add(row.uploaded_by);
    if (typeof row.updated_by === "string") ids.add(row.updated_by);
  }
  return buildDisplayNameMap(serviceClient, ids);
}

function toDocument(row: Record<string, unknown>, names: Map<string, string>) {
  return {
    id: row.id,
    record: row.record,
    recordId: row.record_id,
    recordName: row.record_name,
    recordArchived: !!row.record_archived_at,
    clientId: row.client_id,
    clientName: row.client_name,
    workType: row.work_type ?? null,
    fileName: row.file_name,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes ?? 0),
    uploadedByDisplayName: typeof row.uploaded_by === "string" ? (names.get(row.uploaded_by) ?? "Unknown") : "Unknown",
    createdAtUtc: row.created_at,
    documentType: row.document_type,
    status: row.status,
    reference: row.reference ?? null,
    effectiveFrom: row.effective_from ?? null,
    effectiveTo: row.effective_to ?? null,
    note: row.note ?? null,
    familyId: row.family_id,
    version: Number(row.version ?? 1),
    versionCount: Number(row.version_count ?? 1),
    archivedAtUtc: row.archived_at ?? null,
    updatedAtUtc: row.updated_at ?? null,
    updatedByDisplayName: typeof row.updated_by === "string" ? (names.get(row.updated_by) ?? "Unknown") : null,
  };
}

async function handleList(serviceClient: ServiceClient, request: Request, params: URLSearchParams, ownUploader: string | null) {
  const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
  const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(params.get("limit") ?? "24", 10) || 24));

  const { data, error, count } = await applyFilters(
    serviceClient.from("document_register").select(REGISTER_COLUMNS, { count: "exact" }),
    params,
    ownUploader,
    appToday(new Date(), (await loadOrgLocale(serviceClient)).timeZone),
  )
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + limit - 1);
  if (error) return internalError(request, error, "document register");

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const names = await namesFor(serviceClient, rows);
  return jsonResponse({ documents: rows.map((row) => toDocument(row, names)), total: count ?? 0 }, request);
}

/** The filter drawer's options: only clients, types and kinds of work that
 *  have a file, so it never offers a choice that finds nothing. */
async function handleFacets(serviceClient: ServiceClient, request: Request, ownUploader: string | null) {
  const { data, error } = await selectAllRows(() => {
    let q = serviceClient
      .from("document_register")
      .select("id, record, client_id, client_name, document_type, work_type")
      .eq("is_latest", true);
    if (ownUploader) q = q.eq("uploaded_by", ownUploader);
    return q.order("id");
  });
  if (error) return internalError(request, error, "document facets");

  const clients = new Map<string, string>();
  const types = new Set<string>();
  const workTypes = new Set<string>();
  for (const row of data) {
    if (typeof row.client_id === "string") clients.set(row.client_id, String(row.client_name ?? ""));
    if (typeof row.document_type === "string") types.add(row.document_type);
    if (typeof row.work_type === "string" && row.work_type) workTypes.add(row.work_type);
  }
  return jsonResponse({
    clients: [...clients].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    types: [...types].sort(),
    workTypes: [...workTypes].sort(),
  }, request);
}

/** One file's family: every version, removed ones flagged, newest first. */
async function handleVersions(serviceClient: ServiceClient, request: Request, params: URLSearchParams, ownUploader: string | null) {
  const record = params.get("record") ?? "";
  const familyId = params.get("familyId") ?? "";
  if (!(record in REGISTER) || !isUuid(familyId)) return jsonResponse({ error: "Invalid document." }, request, 400);

  let q = serviceClient.from("document_register").select(REGISTER_COLUMNS).eq("record", record).eq("family_id", familyId);
  if (ownUploader) q = q.eq("uploaded_by", ownUploader);
  const { data, error } = await q.order("version", { ascending: false });
  if (error) return internalError(request, error, "document versions");
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const names = await namesFor(serviceClient, rows);
  return jsonResponse({ versions: rows.map((row) => toDocument(row, names)) }, request);
}

async function readRegisterRow(serviceClient: ServiceClient, record: string, documentId: string) {
  const cfg = REGISTER[record];
  const { data, error } = await serviceClient
    .from(cfg.table)
    .select(`id, ${cfg.idColumn}, file_name, storage_path, uploaded_by, created_at, document_type, status, family_id, version, archived_at`)
    .eq("id", documentId)
    .maybeSingle();
  return { cfg, doc: data as (Record<string, unknown> & { uploaded_by: string | null }) | null, error };
}

async function handleUrl(serviceClient: ServiceClient, request: Request, params: URLSearchParams, ownUploader: string | null) {
  const record = params.get("record") ?? "";
  const documentId = params.get("documentId") ?? "";
  if (!(record in REGISTER) || !isUuid(documentId)) return jsonResponse({ error: "Invalid document." }, request, 400);
  const { cfg, doc, error } = await readRegisterRow(serviceClient, record, documentId);
  if (error) return internalError(request, error, "read document");
  if (!doc || (ownUploader && doc.uploaded_by !== ownUploader)) {
    return jsonResponse({ error: "Document not found." }, request, 404);
  }
  const { data: signed, error: signError } = await serviceClient
    .storage
    .from(cfg.bucket)
    .createSignedUrl(String(doc.storage_path), 60, { download: String(doc.file_name) });
  if (signError || !signed?.signedUrl) return internalError(request, signError, "sign document");
  return jsonResponse({ url: signed.signedUrl, fileName: doc.file_name }, request);
}

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const perm = await requirePermission(serviceClient, callerId, ENTITY, "read");
      if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
      // Own: the files you uploaded.
      const ownUploader = perm.level === LEVEL_OWN ? callerId : null;
      const action = params.get("action") ?? "list";
      if (action === "list") return handleList(serviceClient, request, params, ownUploader);
      if (action === "facets") return handleFacets(serviceClient, request, ownUploader);
      if (action === "versions") return handleVersions(serviceClient, request, params, ownUploader);
      if (action === "document_url") return handleUrl(serviceClient, request, params, ownUploader);
      return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
    }

    // Detail edits come one save at a time; this stops a script, not a person.
    const allowed = await takeRateLimitToken(serviceClient, `documents:${callerId}`, 20, 0.5);
    if (!allowed) return jsonResponse({ error: RATE_LIMIT_RESPONSE.error }, request, RATE_LIMIT_RESPONSE.status);

    let payload: Record<string, unknown> = {};
    try {
      payload = await request.json();
    } catch {
      payload = {};
    }
    const action = typeof payload.action === "string" ? payload.action : "";
    if (action !== "update") return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);

    const perm = await requirePermission(serviceClient, callerId, ENTITY, "write");
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);

    const record = typeof payload.record === "string" ? payload.record : "";
    const documentId = typeof payload.documentId === "string" ? payload.documentId : "";
    if (!(record in REGISTER) || !isUuid(documentId)) return jsonResponse({ error: "Invalid document." }, request, 400);
    const { cfg, doc, error } = await readRegisterRow(serviceClient, record, documentId);
    if (error) return internalError(request, error, "read document");
    if (!doc) return jsonResponse({ error: "Document not found." }, request, 404);
    if (perm.level < LEVEL_ALL && doc.uploaded_by !== callerId) {
      return jsonResponse({ error: "You can only change the details of files you uploaded." }, request, 403);
    }

    // Documents write is the gate here, not the record's write; the shared
    // helper rechecks that grant for the Signed rule.
    // deno-lint-ignore no-explicit-any
    return updateDocumentMetadata({ serviceClient, callerId }, cfg, request, doc as any, payload.metadata, false);
  }));
