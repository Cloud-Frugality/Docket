// The files.* tools: finding, reading, uploading, describing, renaming and moving files, through document_administration.

import { DOWNLOADS_AN_HOUR, takeDownloadToken, takeHeavyReadToken } from "../_shared/rate-limit.ts";
import { downloadCeilingReached } from "../_shared/admin-events.ts";
import { folderPaths, placeFor, registerFor } from "../_shared/document-access-load.ts";
import { handleMoveDocument, handleRenameDocument } from "../_shared/document-actions.ts";
import { allowedDocumentTypes } from "../_shared/document-categories.ts";
import type { CategoryField } from "../_shared/document-fields.ts";
import { uploadKindOf } from "../_shared/upload-rules.ts";
import { clientDocumentConfig, engagementDocumentConfig, type RecordContext } from "../_shared/record-documents.ts";
import { endingOf, fileText, type FileText, MAX_UNPACKED, pdfRefusal, withoutPictureFilters } from "../_shared/file-text.ts";
import { MAX_IMAGE_BYTES } from "../_shared/mcp-tools.ts";
import type { ToolArgs } from "../_shared/mcp-tool-args.ts";
import { answersByKey, fileLink, imageType, pickByName, textPart, toBase64, uploadBytes, asContent } from "../_shared/mcp-tool-rules.ts";
import { errorResult, imageResult, textResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import type { Reader } from "../document_administration/reading.ts";
import { handleList, handleVersions } from "../document_administration/lists.ts";
import { handleUrl, STORED_FILE_MISSING } from "../document_administration/reads.ts";
import { handleUpdate } from "../document_administration/file-changes.ts";
import {
  type Row, type Place, type ToolContext, json, TOO_MANY, read, isResult, searched, changed, documentReader, recordRun, documentRun, folderHome,
} from "./context.ts";

// ---------------------------------------------------------------- files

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

export async function searchFiles(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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
  if (args.cursor) params.set("cursor", String(args.cursor));
  const body = await read(await handleList(docs.reader, ctx.request, params), "search the files");
  if (isResult(body)) return body;
  const place = args.clientId || args.engagementId || args.folderId;
  await searched(ctx, args.words ? `Files: "${args.words}"` : place ? "Files in a place" : "Every file");
  const files = ((body.documents ?? []) as Row[]).map(fileOf);
  const nextCursor = typeof body.nextCursor === "string" ? body.nextCursor : null;
  // total counts every match, the pages before this one too.
  return json({ files, total: body.total, totalCapped: body.totalCapped === true, more: nextCursor !== null, nextCursor });
}

/** A form field as an assistant is told about it. */
const fieldOf = (f: CategoryField) => ({
  key: f.key, label: f.label, type: f.type, required: f.required, ...(f.options.length ? { options: f.options } : {}), ...(f.help ? { help: f.help } : {}),
});

export async function listCategories(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const record: Place = args.engagementId ? "engagement" : "client";
  const recordId = args.clientId ?? args.engagementId;
  if (recordId) {
    const place = await placeFor(ctx.serviceClient, ctx.callerId, record, String(recordId));
    if (!place?.seen) return errorResult(`${record === "client" ? "Client" : "Engagement"} not found. Use list_clients or list_engagements to find one the person can see.`);
  }
  const allowed = await allowedDocumentTypes(ctx.serviceClient, record, recordId ? String(recordId) : null);
  return json(allowed.types.map((name) => ({ name, takesReferenceAndDates: allowed.binding.includes(name), fields: (allowed.fields?.[name] ?? []).map(fieldOf) })));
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

export async function getFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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

// The longest a PDF's text read may take. pdf.js has no limit of its own, so a page built to be slow to read would
// hold the worker; it is given up on between pieces of work once this has passed.
const PDF_READ_MS = 20_000;
const PDF_TOO_SLOW = "This PDF takes too long to read here. Open it in Docket instead.";

class TooSlow extends Error {}

/** The work's answer, or TooSlow once the deadline has passed. */
function byDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TooSlow()), Math.max(0, deadline - Date.now()));
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * A PDF's words, through unpdf (pdf.js built to run without a browser). Loaded only when a PDF is read. Looked
 * over first (`pdfRefusal`), as pdf.js would unpack any stream whole, its picture packings taken out
 * (`withoutPictureFilters`) and pictures left alone (`maxImageSize`), as text needs neither, and read a page at a
 * time up to a text limit and a time limit.
 */
/** As much of pdf.js's document and page as is read here. */
interface PdfDocument {
  numPages: number;
  getPage(number: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; cleanup(): void }>;
  destroy(): Promise<void>;
}

async function pdfText(bytes: Uint8Array): Promise<FileText> {
  const refused = await pdfRefusal(bytes);
  if (refused) return { ok: false, error: refused };
  const deadline = Date.now() + PDF_READ_MS;
  let pdf: { destroy(): Promise<void> } | undefined;
  let gaveUp = false;
  try {
    const { getDocumentProxy } = await import("npm:unpdf@3.1.0");
    const loading = getDocumentProxy(withoutPictureFilters(bytes), { maxImageSize: 1 }) as Promise<PdfDocument>;
    // One that loads only after the deadline is closed as soon as it has.
    loading.then((late) => (gaveUp ? late.destroy().catch(() => {}) : undefined), () => {});
    const document = await byDeadline(loading, deadline);
    pdf = document;
    const pages: string[] = [];
    let length = 0;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await byDeadline(document.getPage(number), deadline);
      const { items } = await byDeadline(page.getTextContent(), deadline);
      const words = (items as { str?: string; hasEOL?: boolean }[])
        .filter((item) => item.str !== undefined)
        .map((item) => `${item.str}${item.hasEOL ? "\n" : ""}`)
        .join("");
      page.cleanup();
      length += words.length + 1;
      if (length > MAX_UNPACKED) return { ok: false, error: "This PDF holds more text than can be read here. Open it in Docket instead." };
      pages.push(words);
    }
    // As unpdf's own mergePages gave it.
    return { ok: true, text: pages.join("\n").replace(/\s+/g, " ").trim() };
  } catch (error) {
    if (error instanceof TooSlow) {
      gaveUp = true;
      return { ok: false, error: PDF_TOO_SLOW };
    }
    console.error("pdf text:", error instanceof Error ? error.message : error);
    return { ok: false, error: "This PDF could not be read." };
  } finally {
    // Destroying stops pdf.js's work on a page it was still reading.
    await pdf?.destroy().catch(() => {});
  }
}

export async function readFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await versionsOf(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const version = args.version === undefined ? latestOf(found.versions) : found.versions.find((v) => v.version === args.version);
  if (!version) return errorResult(`That file has no version ${args.version}. It has versions 1 to ${Math.max(...found.versions.map((v) => Number(v.version)))}.`);
  if (version.archivedAtUtc) return errorResult("That version is in the recycle bin.");
  const name = String(version.fileName ?? "");
  const ending = endingOf(name);
  const picture = imageType(ending);
  if (!picture && !READABLE.includes(ending)) return errorResult(`A .${ending || "file"} file can't be read as text.`);
  // Sent as base64 in the answer, so a large picture would crowd out everything else.
  if (picture && Number(version.sizeBytes ?? 0) > MAX_IMAGE_BYTES) {
    return errorResult(`This picture is ${Math.ceil(Number(version.sizeBytes) / 1024)} KB; an assistant is shown pictures up to ${MAX_IMAGE_BYTES / 1024} KB. Open it in Docket instead.`);
  }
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
  const head = `${name} (version ${version.version})`;
  if (picture) {
    if (bytes.length > MAX_IMAGE_BYTES) return errorResult(`This picture is ${Math.ceil(bytes.length / 1024)} KB; an assistant is shown pictures up to ${MAX_IMAGE_BYTES / 1024} KB. Open it in Docket instead.`);
    return imageResult(head, toBase64(bytes), picture);
  }
  const words = ending === "pdf" ? await pdfText(bytes) : await fileText(bytes, name);
  if (!words.ok) return errorResult(words.error);
  if (!words.text) return textResult(`${head}\n\n(No text in this file.)`);
  const offset = Number(args.offset ?? 0);
  if (offset >= words.text.length) return errorResult(`The text is ${words.text.length.toLocaleString("en-GB")} characters long, so there is nothing from offset ${offset}.`);
  const part = textPart(words.text, offset);
  const to = offset + part.text.length;
  const where = part.next === null && offset === 0
    ? ""
    : `\nCharacters ${offset.toLocaleString("en-GB")} to ${to.toLocaleString("en-GB")} of ${part.total.toLocaleString("en-GB")}.`;
  const next = part.next === null ? "" : `\n\n[${(part.total - to).toLocaleString("en-GB")} more characters. Call read_file again with offset ${part.next} for the next part.]`;
  return textResult(`${head}${where}\n\n${asContent(part.text, crypto.randomUUID().slice(0, 8))}${next}`);
}

// ---------------------------------------------------------------- uploading, organising and describing files

/** The status as the server spells it. */
const fileStatus = (status: unknown) => (typeof status === "string" ? status[0].toUpperCase() + status.slice(1) : status);

/** A category's extra fields' answers, sent by name or key, as the file keeps them; or why not. */
function categoryAnswers(fields: readonly CategoryField[], category: string, sent: Record<string, string>, stored: Record<string, string>): Record<string, string> | ToolResult {
  const named = answersByKey(fields.map((f) => ({ key: f.key, label: f.label })), sent, `"${category}" category's form`);
  if (!named.ok) return errorResult(named.error);
  const custom = { ...stored };
  for (const [key, value] of Object.entries(named.answers)) {
    if (value) custom[key] = value;
    else delete custom[key];
  }
  return custom;
}

export async function uploadFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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
    let custom: Record<string, string> = {};
    if (args.fields) {
      const answers = categoryAnswers(offered.fields?.[category.item.name] ?? [], category.item.name, args.fields as Record<string, string>, {});
      if (isResult(answers)) return answers;
      custom = answers;
    }
    // Final, as a file is filed when nothing else is said.
    metadata = {
      documentType: category.item.name,
      status: args.status ? fileStatus(args.status) : "Final",
      reference: args.reference ?? null,
      effectiveFrom: args.effectiveFrom ?? null,
      effectiveTo: args.effectiveTo ?? null,
      note: args.note ?? null,
      custom,
    };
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
  await changed(ctx, "file", fileId, fileName, versionOf ? `Uploaded version ${version?.version ?? ""}.`.replace(" .", ".") : `Uploaded the file, as ${metadata.status}.`);
  return json({
    fileId,
    name: fileName,
    version: version?.version ?? null,
    status: metadata.status,
    sizeBytes: bytes.length,
    link: fileLink({ record, id: filed.id, recordId, folderId, familyId: fileId }),
  });
}

export async function updateFileDetails(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await liveLatest(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const latest = found.latest;
  const record: Place = latest.record === "client" ? "client" : "engagement";
  const kept = String(latest.documentType ?? "");
  // The category it has stays offered, even one since switched off.
  const allowed = await allowedDocumentTypes(ctx.serviceClient, record, String(latest.recordId), kept);
  let category = kept;
  if (args.category) {
    const picked = pickByName(allowed.types.map((name) => ({ name })), String(args.category), "document category");
    if (!picked.ok) return errorResult(picked.error);
    category = picked.item.name;
  }
  // A new category drops the old one's answers, as the app does.
  let custom = (category === kept ? (latest.custom ?? {}) : {}) as Record<string, string>;
  if (args.fields) {
    const answers = categoryAnswers(allowed.fields?.[category] ?? [], category, args.fields as Record<string, string>, custom);
    if (isResult(answers)) return answers;
    custom = answers;
  }
  const keep = (sent: unknown, stored: unknown) => (sent === "none" ? null : sent ?? stored ?? null);
  const metadata = {
    documentType: category,
    status: args.status ? fileStatus(args.status) : latest.status,
    reference: keep(args.reference, latest.reference),
    effectiveFrom: keep(args.effectiveFrom, latest.effectiveFrom),
    effectiveTo: keep(args.effectiveTo, latest.effectiveTo),
    note: keep(args.note, latest.note),
    custom,
  };
  const body = await documentRun(ctx, handleUpdate, { record, documentId: latest.id, metadata }, "change the file's details");
  if (isResult(body)) return body;
  const what = [
    category !== kept ? `category to "${category}"` : "",
    args.status && metadata.status !== latest.status ? `status from ${latest.status} to ${metadata.status}` : "",
    args.reference !== undefined ? "reference" : "",
    args.effectiveFrom !== undefined || args.effectiveTo !== undefined ? "dates" : "",
    args.note !== undefined ? "note" : "",
    args.fields ? "fields" : "",
  ].filter(Boolean);
  await changed(ctx, "file", String(args.fileId), String(latest.fileName), `Changed its details: ${what.join(", ") || "saved them as they were"}.`);
  return json({ fileId: args.fileId, name: latest.fileName, category, status: metadata.status, saved: true });
}

export async function renameFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await liveLatest(ctx, String(args.fileId));
  if (isResult(found)) return found;
  const was = String(found.latest.fileName);
  const body = await documentRun(ctx, handleRenameDocument, { record: found.latest.record, documentId: found.latest.id, fileName: args.name }, "rename the file");
  if (isResult(body)) return body;
  await changed(ctx, "file", String(args.fileId), String(args.name), `Renamed it from "${was}".`);
  return json({ fileId: args.fileId, name: args.name });
}

export async function moveFile(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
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
