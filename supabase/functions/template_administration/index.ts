import { internalError, jsonResponse } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import type { ServiceClient } from "../_shared/service-client.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { isUniqueViolation, isUuid } from "../_shared/validation.ts";
import { callerTeams, requirePermission, type AccessAction, type CallerTeams } from "../_shared/permissions.ts";
import { selectAllRows } from "../_shared/paging.ts";
import { cleanTeamDetails } from "../_shared/team-rules.ts";
import { MAX_TEMPLATE_FILE_BYTES, readDocxFile, templateFromDocx } from "../_shared/docx-template.ts";
import { categoryOfferError, idList } from "../_shared/list-links.ts";
import {
  BUILTIN_PLACEHOLDERS,
  canSeeTemplate,
  changeSummary,
  type FieldDef,
  fieldPlaceholders,
  forkEditModeError,
  isBuiltinPlaceholder,
  normalizeSections,
  publishBlockers,
  reconcileFields,
  type Section,
  templateEditError,
} from "../_shared/template-rules.ts";

// Templates
// A template is sections of Markdown with {field_key} placeholders, and its
// fields are derived from them on every save (template-rules.ts). A Word
// template's sections and fields are read from its file (docx-template.ts),
// which owns their text; the app only sets what the file can't say. The row is
// the working draft; publishing freezes it as the next template_versions row,
// which is what documents point at.
//
// On top of the access role, organisation templates are a global admin's and
// team templates their team admins'. Everyone sees organisation templates and
// their own teams'.
const ENTITY = "Templates";
const FILE_BUCKET = "template-files";

const SUMMARY_COLUMNS =
  "id, name, description, scope, team_id, document_category_id, engagement_type_id, requires_client, requires_engagement, status, current_version, has_unpublished_changes, forked_from_template_id, forked_from_version, source_file_path, source_file_name, updated_at, updated_by, teams(name), document_categories(name), engagement_types(name)";

type TemplateRow = Record<string, unknown> & { id: string; scope: string; team_id: string | null };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const nameOf = (embed: unknown) => str((embed as { name?: unknown } | null)?.name);

function summaryOf(t: Record<string, unknown>, teams: CallerTeams, names: Map<string, string>) {
  const scope = { scope: str(t.scope), team_id: typeof t.team_id === "string" ? t.team_id : null };
  return {
    id: str(t.id),
    name: str(t.name),
    description: str(t.description),
    scope: scope.scope,
    teamId: scope.team_id,
    teamName: nameOf(t.teams),
    documentCategoryId: typeof t.document_category_id === "string" ? t.document_category_id : null,
    documentCategoryName: nameOf(t.document_categories),
    engagementTypeId: typeof t.engagement_type_id === "string" ? t.engagement_type_id : null,
    engagementTypeName: nameOf(t.engagement_types),
    requiresClient: t.requires_client === true,
    requiresEngagement: t.requires_engagement === true,
    status: str(t.status),
    currentVersion: typeof t.current_version === "number" ? t.current_version : 0,
    hasUnpublishedChanges: t.has_unpublished_changes === true,
    forkedFromTemplateId: typeof t.forked_from_template_id === "string" ? t.forked_from_template_id : null,
    forkedFromVersion: typeof t.forked_from_version === "number" ? t.forked_from_version : null,
    // Made from a Word file, which then owns its text and fields.
    fromWord: typeof t.source_file_path === "string",
    sourceFileName: str(t.source_file_name),
    updatedAtUtc: str(t.updated_at),
    updatedByDisplayName: typeof t.updated_by === "string" ? (names.get(t.updated_by) ?? "Unknown") : "-",
    // Whether this caller may change it, so the app shows Edit only where it
    // would work; the mutations re-check.
    canEdit: templateEditError(teams, scope) === null,
  };
}

function fieldOf(f: Record<string, unknown>): FieldDef {
  return {
    key: str(f.key),
    label: str(f.label),
    type: str(f.type) as FieldDef["type"],
    required: f.required === true,
    default_value: str(f.default_value),
    help_text: str(f.help_text),
    options: Array.isArray(f.options) ? (f.options as string[]) : [],
    config: (f.config ?? {}) as Record<string, unknown>,
    sort_order: typeof f.sort_order === "number" ? f.sort_order : 0,
    is_orphaned: f.is_orphaned === true,
  };
}

async function loadFields(serviceClient: ServiceClient, templateId: string): Promise<FieldDef[] | null> {
  const { data, error } = await serviceClient
    .from("template_fields")
    .select("key, label, type, required, default_value, help_text, options, config, sort_order, is_orphaned")
    .eq("template_id", templateId)
    .order("sort_order")
    .order("key");
  if (error) {
    console.error("loadFields:", error.message);
    return null;
  }
  return (data ?? []).map(fieldOf);
}

/** The template, if it exists and the caller may see it; else the response. */
async function visibleTemplate(
  serviceClient: ServiceClient,
  teams: CallerTeams,
  request: Request,
  templateId: string,
  columns = "id, scope, team_id, status, current_version, body, forked_from_template_id, source_file_path",
): Promise<TemplateRow | Response> {
  if (!isUuid(templateId)) return jsonResponse({ error: "A valid template id is required." }, request, 400);
  const { data, error } = await serviceClient.from("templates").select(columns).eq("id", templateId).maybeSingle();
  if (error) return internalError(request, error, "template read");
  const row = data as TemplateRow | null;
  if (!row || !canSeeTemplate(teams, row)) return jsonResponse({ error: "Template not found." }, request, 404);
  return row;
}

/** The latest published snapshot, or null before the first publish. */
async function latestVersion(serviceClient: ServiceClient, templateId: string, version: number) {
  if (version < 1) return null;
  const { data } = await serviceClient
    .from("template_versions").select("body, fields").eq("template_id", templateId).eq("version", version).maybeSingle();
  if (!data) return null;
  return { body: (data.body ?? []) as Section[], fields: ((data.fields ?? []) as Record<string, unknown>[]).map(fieldOf) };
}

/** The details a create or details update carries, checked against their
 *  tables; else the refusal message. `teamId` is the template's team, null
 *  for an organisation template. */
async function detailsFrom(serviceClient: ServiceClient, payload: Record<string, unknown>, teamId: string | null) {
  const details = cleanTeamDetails(payload.name, payload.description, "template");
  if ("error" in details) return { error: details.error };
  const categoryId = typeof payload.documentCategoryId === "string" && payload.documentCategoryId ? payload.documentCategoryId : null;
  const typeId = typeof payload.engagementTypeId === "string" && payload.engagementTypeId ? payload.engagementTypeId : null;
  if ((categoryId && !isUuid(categoryId)) || (typeId && !isUuid(typeId))) return { error: "Invalid category or engagement type." };
  const requiresClient = payload.requiresClient === true;
  const requiresEngagement = payload.requiresEngagement === true;
  if (requiresEngagement && !requiresClient) return { error: "A template that needs an engagement needs its client too." };
  const [category, type] = await Promise.all([
    categoryId
      ? serviceClient.from("document_categories")
        .select("id, name, document_category_engagement_types(engagement_type_id), document_category_business_units(business_unit_id)")
        .eq("id", categoryId).maybeSingle()
      : { data: null },
    typeId ? serviceClient.from("engagement_types").select("id").eq("id", typeId).maybeSingle() : { data: true },
  ]);
  if (categoryId && !category.data) return { error: "That document category does not exist." };
  if (!type.data) return { error: "That engagement type does not exist." };
  // The category must be one offered for this type and this team's business unit.
  if (category.data) {
    const c = category.data as Record<string, unknown>;
    const team = teamId ? await serviceClient.from("teams").select("business_unit_id").eq("id", teamId).maybeSingle() : { data: null };
    const refused = categoryOfferError(
      {
        name: str(c.name),
        typeIds: ((c.document_category_engagement_types ?? []) as { engagement_type_id: string }[]).map((r) => r.engagement_type_id),
        unitIds: ((c.document_category_business_units ?? []) as { business_unit_id: string }[]).map((r) => r.business_unit_id),
      },
      typeId,
      typeof team.data?.business_unit_id === "string" ? team.data.business_unit_id : null,
      teamId !== null,
    );
    if (refused) return { error: refused };
  }
  return {
    value: {
      name: details.name,
      description: details.description,
      document_category_id: categoryId,
      engagement_type_id: typeId,
      requires_client: requiresClient,
      requires_engagement: requiresEngagement,
    },
  };
}

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
  const teams = await callerTeams(serviceClient, callerId);

  // Reads
  if (request.method === "GET") {
    const url = new URL(request.url);
    const resource = url.searchParams.get("resource");

    // Document categories: a reference list every signed-in user reads (the
    // template forms offer it), with how many templates use each.
    if (resource === "categories") {
      const { data: categories, error } = await selectAllRows(() =>
        serviceClient.from("document_categories").select("id, name, code, sort_order, is_active").order("sort_order").order("id")
      );
      if (error) return internalError(request, error, "categories");
      const { data: uses, error: useErr } = await selectAllRows(() =>
        serviceClient.from("templates").select("document_category_id").order("id")
      );
      if (useErr) return internalError(request, useErr, "category use");
      const counts = new Map<string, number>();
      for (const u of uses) counts.set(String(u.document_category_id), (counts.get(String(u.document_category_id)) ?? 0) + 1);
      // The engagement types and business units each is offered to; none means all.
      const [typeLinks, unitLinks] = await Promise.all([
        selectAllRows(() => serviceClient.from("document_category_engagement_types").select("category_id, engagement_type_id").order("category_id").order("engagement_type_id")),
        selectAllRows(() => serviceClient.from("document_category_business_units").select("category_id, business_unit_id").order("category_id").order("business_unit_id")),
      ]);
      if (typeLinks.error || unitLinks.error) return internalError(request, typeLinks.error ?? unitLinks.error, "category links");
      return jsonResponse({
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          code: c.code,
          sortOrder: c.sort_order,
          isActive: c.is_active,
          templateCount: counts.get(String(c.id)) ?? 0,
          engagementTypeIds: typeLinks.data.filter((l) => l.category_id === c.id).map((l) => String(l.engagement_type_id)),
          businessUnitIds: unitLinks.data.filter((l) => l.category_id === c.id).map((l) => String(l.business_unit_id)),
        })),
      }, request);
    }

    const perm = await requirePermission(serviceClient, callerId, ENTITY, "read");
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
    const templateId = url.searchParams.get("templateId") ?? "";

    // One template's working draft: its details, sections and fields.
    if (resource === "template") {
      const found = await visibleTemplate(serviceClient, teams, request, templateId, SUMMARY_COLUMNS + ", body");
      if (found instanceof Response) return found;
      const fields = await loadFields(serviceClient, templateId);
      if (!fields) return jsonResponse({ error: "Unable to load the template's fields." }, request, 500);
      const names = await buildDisplayNameMap(serviceClient, [str(found.updated_by)].filter(Boolean));
      return jsonResponse({
        template: summaryOf(found, teams, names),
        sections: found.body ?? [],
        fields,
      }, request);
    }

    // What publishing would change, and what stands in its way.
    if (resource === "publish_preview") {
      const found = await visibleTemplate(serviceClient, teams, request, templateId);
      if (found instanceof Response) return found;
      const fields = await loadFields(serviceClient, templateId);
      if (!fields) return jsonResponse({ error: "Unable to load the template's fields." }, request, 500);
      const sections = (found.body ?? []) as Section[];
      const previous = await latestVersion(serviceClient, templateId, Number(found.current_version));
      return jsonResponse({
        nextVersion: Number(found.current_version) + 1,
        changes: changeSummary(previous, { body: sections, fields }),
        blockers: publishBlockers(sections, fields),
      }, request);
    }

    // The published versions, newest first.
    if (resource === "versions") {
      const found = await visibleTemplate(serviceClient, teams, request, templateId);
      if (found instanceof Response) return found;
      const { data, error } = await serviceClient
        .from("template_versions").select("version, published_at, published_by").eq("template_id", templateId).order("version", { ascending: false });
      if (error) return internalError(request, error, "versions");
      const names = await buildDisplayNameMap(serviceClient, (data ?? []).map((v) => str(v.published_by)).filter(Boolean));
      return jsonResponse({
        versions: (data ?? []).map((v) => ({
          version: v.version,
          publishedAtUtc: v.published_at,
          publishedByDisplayName: names.get(str(v.published_by)) ?? "Unknown",
        })),
      }, request);
    }

    // Default: every template the caller can see.
    const { data: rows, error } = await selectAllRows(() =>
      serviceClient.from("templates").select(SUMMARY_COLUMNS).order("name").order("id")
    );
    if (error) return internalError(request, error, "templates");
    const visible = rows.filter((t) =>
      canSeeTemplate(teams, { scope: str(t.scope), team_id: typeof t.team_id === "string" ? t.team_id : null })
    );
    const names = await buildDisplayNameMap(serviceClient, visible.map((t) => str(t.updated_by)).filter(Boolean));
    return jsonResponse({ templates: visible.map((t) => summaryOf(t, teams, names)) }, request);
  }

  // Mutations
  const allowed = await takeRateLimitToken(serviceClient, `templates:${callerId}`, 60, 1);
  if (!allowed) return jsonResponse(RATE_LIMIT_RESPONSE, request, 429);
  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";
  const templateId = typeof payload.templateId === "string" ? payload.templateId : "";

  /** The template, if this caller can see and edit it; else the response. */
  async function editableTemplate(): Promise<TemplateRow | Response> {
    const found = await visibleTemplate(serviceClient, teams, request, templateId);
    if (found instanceof Response) return found;
    const editError = templateEditError(teams, found);
    if (editError) return jsonResponse({ error: editError }, request, 403);
    return found;
  }

  // A Word file, uploaded by this caller (or already the template's), read.
  // Returns the reading, or the refusal.
  const readUpload = async (path: unknown, ownPath: string | null = null) => {
    if (typeof path !== "string" || !path || (!path.startsWith(`uploads/${callerId}/`) && path !== ownPath)) {
      return { refusal: jsonResponse({ error: "Upload the Word file first." }, request, 400) };
    }
    const { data: blob, error } = await serviceClient.storage.from(FILE_BUCKET).download(path);
    if (error || !blob) return { refusal: jsonResponse({ error: "The uploaded file could not be found. Upload it again." }, request, 400) };
    const read = await readDocxFile(new Uint8Array(await blob.arrayBuffer()), BUILTIN_PLACEHOLDERS);
    return { read };
  };

  // Where the browser puts a Word file before anything is saved.
  const fileUploadUrl = async (): Promise<Response> => {
    const fileName = str(payload.fileName).trim();
    const sizeBytes = Number(payload.sizeBytes ?? 0);
    if (!/\.docx$/i.test(fileName) || fileName.length > 255) return jsonResponse({ error: "Pick a Word document (.docx)." }, request, 400);
    if (!(sizeBytes > 0) || sizeBytes > MAX_TEMPLATE_FILE_BYTES) return jsonResponse({ error: "The file must be 20 MB or smaller." }, request, 400);
    const path = `uploads/${callerId}/${crypto.randomUUID()}.docx`;
    const { data, error } = await serviceClient.storage.from(FILE_BUCKET).createSignedUploadUrl(path);
    if (error || !data?.token) return internalError(request, error, "sign template upload");
    return jsonResponse({ path, token: data.token }, request);
  };

  // What an uploaded file holds: its sections, fields and problems, for the
  // form to show before anything is saved.
  const readFile = async (): Promise<Response> => {
    const { read, refusal } = await readUpload(payload.path);
    if (refusal) return refusal;
    return jsonResponse(read, request);
  };

  // A new upload in place of a template's file. The file decides the text and
  // fields again; edit modes, help and table columns carry over by key.
  const replaceFile = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    if (found.status === "archived") return jsonResponse({ error: "Restore the template before changing it." }, request, 400);
    const { read, refusal } = await readUpload(payload.path);
    if (refusal) return refusal;
    if (read!.problems.length) return jsonResponse({ error: read!.problems.join(" "), problems: read!.problems }, request, 400);
    const current = await loadFields(serviceClient, templateId);
    if (!current) return jsonResponse({ error: "Unable to load the template's fields." }, request, 500);
    const next = templateFromDocx(read!, (found.body ?? []) as Section[], current);
    const sections = normalizeSections(next.sections);
    if (!sections.ok) return jsonResponse({ error: sections.error }, request, 400);
    const { error } = await serviceClient.rpc("replace_template_file", {
      p_template_id: templateId,
      p_path: payload.path,
      p_file_name: str(payload.fileName).trim().slice(0, 255),
      p_body: sections.value,
      p_fields: next.fields,
      p_actor: callerId,
    });
    if (error) return internalError(request, error, "replace template file");
    return jsonResponse({ message: "Word file replaced." }, request);
  };

  const createTemplate = async (): Promise<Response> => {
    const scope = payload.scope === "organisation" ? "organisation" : payload.scope === "team" ? "team" : "";
    if (!scope) return jsonResponse({ error: "scope must be organisation or team." }, request, 400);
    const teamId = scope === "team" && typeof payload.teamId === "string" ? payload.teamId : null;
    if (scope === "team" && !isUuid(teamId)) return jsonResponse({ error: "A team template needs its team." }, request, 400);
    const editError = templateEditError(teams, { scope, team_id: teamId });
    if (teamId) {
      const { data: team } = await serviceClient.from("teams").select("is_active").eq("id", teamId).maybeSingle();
      if (!team) return jsonResponse({ error: "That team does not exist." }, request, 400);
      if (team.is_active === false) return jsonResponse({ error: "That team is inactive. Pick an active team." }, request, 400);
    }
    if (editError) return jsonResponse({ error: editError }, request, 403);
    const details = await detailsFrom(serviceClient, payload, teamId);
    if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
    // Every template starts from a Word file; its sections and fields come from it.
    const { read, refusal } = await readUpload(payload.sourcePath);
    if (refusal) return refusal;
    if (read!.problems.length) return jsonResponse({ error: read!.problems.join(" "), problems: read!.problems }, request, 400);
    const next = templateFromDocx(read!, [], []);
    const body = normalizeSections(next.sections);
    if (!body.ok) return jsonResponse({ error: body.error }, request, 400);
    const { data: org, error: orgErr } = await serviceClient.from("organisations").select("id").order("created_at").limit(1).single();
    if (orgErr) return internalError(request, orgErr, "organisation");
    const { data, error } = await serviceClient
      .from("templates")
      .insert({
        organisation_id: org.id,
        scope,
        team_id: teamId,
        ...details.value,
        body: body.value,
        source_file_path: payload.sourcePath,
        source_file_name: str(payload.sourceFileName).trim().slice(0, 255),
        created_by: callerId,
        updated_by: callerId,
      })
      .select("id")
      .single();
    if (error) {
      if (isUniqueViolation(error)) return jsonResponse({ error: "A template with that name already exists here." }, request, 409);
      return internalError(request, error, "template insert");
    }
    const { error: fieldErr } = await serviceClient.rpc("save_template_draft", {
      p_template_id: data.id,
      p_body: body.value,
      p_fields: next.fields,
      p_actor: callerId,
    });
    if (fieldErr) {
      // Half a template is worse than none.
      await serviceClient.from("templates").delete().eq("id", data.id);
      return internalError(request, fieldErr, "template fields");
    }
    return jsonResponse({ message: "Template created.", id: data.id }, request);
  };

  const updateDetails = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    const details = await detailsFrom(serviceClient, payload, found.team_id);
    if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
    const { error } = await serviceClient
      .from("templates")
      .update({ ...details.value, updated_at: new Date().toISOString(), updated_by: callerId })
      .eq("id", templateId);
    if (error) {
      if (isUniqueViolation(error)) return jsonResponse({ error: "A template with that name already exists here." }, request, 409);
      return internalError(request, error, "template details");
    }
    return jsonResponse({ message: "Template details saved." }, request);
  };

  // The editor's save: check the body, find its placeholders, reconcile the
  // fields against them and write both in one transaction. The published
  // version, if any, is untouched.
  const saveDraft = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    if (found.status === "archived") return jsonResponse({ error: "Restore the template before changing it." }, request, 400);
    const sections = normalizeSections(payload.sections);
    if (!sections.ok) return jsonResponse({ error: sections.error }, request, 400);
    const forkError = forkEditModeError(
      (found.body ?? []) as Section[],
      sections.value,
      found.forked_from_template_id !== null,
      teams.globalAdmin,
    );
    if (forkError) return jsonResponse({ error: forkError }, request, 403);
    const current = await loadFields(serviceClient, templateId);
    if (!current) return jsonResponse({ error: "Unable to load the template's fields." }, request, 500);
    let edits = (payload.fieldEdits && typeof payload.fieldEdits === "object" ? payload.fieldEdits : {}) as Record<string, unknown>;
    // A Word template's text and field definitions are the file's: only the
    // section settings and a field's help, default and columns change here.
    if (typeof found.source_file_path === "string") {
      const stored = (found.body ?? []) as Section[];
      sections.value = stored.map((s) => {
        const asked = sections.value.find((x) => x.key === s.key);
        return asked ? { ...s, edit_mode: asked.edit_mode, default_included: asked.default_included, include_if: asked.include_if } : s;
      });
      edits = Object.fromEntries(Object.entries(edits).flatMap(([key, raw]) => {
        const field = current.find((f) => f.key === key);
        if (!field) return [];
        const e = (raw ?? {}) as Record<string, unknown>;
        return [[key, { ...field, default_value: e.default_value ?? field.default_value, help_text: e.help_text ?? field.help_text, config: field.type === "table" ? (e.config ?? field.config) : field.config }]];
      }));
    }
    const deleteKeys = Array.isArray(payload.deleteFieldKeys) ? payload.deleteFieldKeys.filter((k): k is string => typeof k === "string") : [];
    // The order the author set in the fields panel, if they moved any.
    const order = Array.isArray(payload.fieldOrder) ? payload.fieldOrder.filter((k): k is string => typeof k === "string") : [];
    // A field saved under a built-in's name goes: the app fills that one now.
    const own = current.filter((f) => !isBuiltinPlaceholder(f.key));
    const fields = reconcileFields(own, fieldPlaceholders(sections.value), edits, deleteKeys, order);
    if (!fields.ok) return jsonResponse({ error: fields.error }, request, 400);
    const { error } = await serviceClient.rpc("save_template_draft", {
      p_template_id: templateId,
      p_body: sections.value,
      p_fields: fields.value,
      p_actor: callerId,
    });
    if (error) return internalError(request, error, "save draft");
    return jsonResponse({ message: "Draft saved.", fields: fields.value }, request);
  };

  const publish = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    if (found.status === "archived") return jsonResponse({ error: "Restore the template before publishing it." }, request, 400);
    const fields = await loadFields(serviceClient, templateId);
    if (!fields) return jsonResponse({ error: "Unable to load the template's fields." }, request, 500);
    const blockers = publishBlockers((found.body ?? []) as Section[], fields);
    if (blockers.length) return jsonResponse({ error: blockers.join(" "), blockers }, request, 400);
    const { data, error } = await serviceClient.rpc("publish_template", { p_template_id: templateId, p_actor: callerId });
    if (error) return internalError(request, error, "publish");
    return jsonResponse({ message: `Version ${data} published.`, version: data }, request);
  };

  // Archive takes a template out of use without touching its versions;
  // restore brings it back as it was.
  const setArchived = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    const archived = payload.archived === true;
    const status = archived ? "archived" : Number(found.current_version) > 0 ? "published" : "draft";
    const { error } = await serviceClient
      .from("templates").update({ status, updated_at: new Date().toISOString(), updated_by: callerId }).eq("id", templateId);
    if (error) return internalError(request, error, "template archive");
    return jsonResponse({ message: archived ? "Template archived." : "Template restored." }, request);
  };

  // Only a template that was never published goes for good; a published one
  // archives, because its versions may be in use.
  const deleteTemplate = async (): Promise<Response> => {
    const found = await editableTemplate();
    if (found instanceof Response) return found;
    if (Number(found.current_version) > 0) {
      return jsonResponse({ error: "A published template cannot be deleted. Archive it instead." }, request, 400);
    }
    const { error } = await serviceClient.from("templates").delete().eq("id", templateId);
    if (error) return internalError(request, error, "template delete");
    return jsonResponse({ message: "Template deleted." }, request);
  };

  // Document categories: global admins keep the list. In use, a category is
  // switched off rather than deleted.
  const saveCategory = async (): Promise<Response> => {
    if (!teams.globalAdmin) return jsonResponse({ error: "Only a global admin can change document categories." }, request, 403);
    const details = cleanTeamDetails(payload.name, "", "category");
    if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
    // The short code reference numbers use, such as SOW.
    const code = typeof payload.code === "string" ? payload.code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{0,10}$/.test(code)) return jsonResponse({ error: "A code is up to 10 capital letters or digits." }, request, 400);
    const typeIds = idList(payload.engagementTypeIds);
    const unitIds = idList(payload.businessUnitIds);
    if (!typeIds || !unitIds) return jsonResponse({ error: "Engagement types and business units must be lists." }, request, 400);
    // Saved with the category; one that has since gone refuses the lot.
    const saveLinks = async (id: string): Promise<Response | null> => {
      const { error } = await serviceClient.rpc("replace_document_category_links", { p_category_id: id, p_type_ids: typeIds, p_unit_ids: unitIds });
      if (!error) return null;
      if (error.code === "23503") return jsonResponse({ error: "One of those engagement types or business units no longer exists." }, request, 400);
      return internalError(request, error, "category links");
    };
    const categoryId = typeof payload.categoryId === "string" ? payload.categoryId : "";
    if (categoryId) {
      if (!isUuid(categoryId)) return jsonResponse({ error: "Invalid category id." }, request, 400);
      const { data, error } = await serviceClient
        .from("document_categories")
        .update({ name: details.name, code, is_active: payload.isActive !== false, updated_at: new Date().toISOString(), updated_by: callerId })
        .eq("id", categoryId)
        .select("id");
      if (error) {
        if (isUniqueViolation(error)) return jsonResponse({ error: "A category with that name already exists." }, request, 409);
        return internalError(request, error, "category update");
      }
      if ((data ?? []).length === 0) return jsonResponse({ error: "Category not found." }, request, 404);
      const linksRefused = await saveLinks(categoryId);
      if (linksRefused) return linksRefused;
      return jsonResponse({ message: "Category saved." }, request);
    }
    const { data: org, error: orgErr } = await serviceClient.from("organisations").select("id").order("created_at").limit(1).single();
    if (orgErr) return internalError(request, orgErr, "organisation");
    const { data: last } = await serviceClient
      .from("document_categories").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await serviceClient
      .from("document_categories")
      .insert({ organisation_id: org.id, name: details.name, code, sort_order: Number(last?.sort_order ?? 0) + 1, created_by: callerId })
      .select("id")
      .single();
    if (error) {
      if (isUniqueViolation(error)) return jsonResponse({ error: "A category with that name already exists." }, request, 409);
      return internalError(request, error, "category insert");
    }
    const linksRefused = await saveLinks(String(data.id));
    if (linksRefused) return linksRefused;
    return jsonResponse({ message: "Category created.", id: data.id }, request);
  };

  // Only a category nothing uses can go; the rest are switched off instead.
  const deleteCategory = async (): Promise<Response> => {
    if (!teams.globalAdmin) return jsonResponse({ error: "Only a global admin can change document categories." }, request, 403);
    const categoryId = payload.categoryId;
    if (!isUuid(categoryId)) return jsonResponse({ error: "Invalid category id." }, request, 400);
    const inUse = jsonResponse({ error: "This category is in use. Switch it off instead." }, request, 409);
    // Documents would quietly lose their category, so they are counted here;
    // the database refuses one a template still uses.
    const documents = await serviceClient.from("documents").select("id", { count: "exact", head: true }).eq("document_category_id", categoryId);
    if (documents.error) return internalError(request, documents.error, "category use");
    if ((documents.count ?? 0) > 0) return inUse;
    const { data, error } = await serviceClient.from("document_categories").delete().eq("id", categoryId).select("id");
    if (error) {
      if (error.code === "23503") return inUse;
      return internalError(request, error, "category delete");
    }
    if ((data ?? []).length === 0) return jsonResponse({ error: "Category not found." }, request, 404);
    return jsonResponse({ message: "Category deleted." }, request);
  };

  // One table binds each mutation to its permission on the Templates entity;
  // the team rules run inside the handlers. Categories are a global admin's
  // reference list and take no Templates grant.
  const MUTATIONS: Record<string, { permission: AccessAction | null; run: () => Promise<Response> }> = {
    create: { permission: "write", run: createTemplate },
    file_upload_url: { permission: "write", run: fileUploadUrl },
    read_file: { permission: "write", run: readFile },
    replace_file: { permission: "write", run: replaceFile },
    update_details: { permission: "write", run: updateDetails },
    save_draft: { permission: "write", run: saveDraft },
    publish: { permission: "write", run: publish },
    set_archived: { permission: "delete", run: setArchived },
    delete: { permission: "delete", run: deleteTemplate },
    save_category: { permission: null, run: saveCategory },
    delete_category: { permission: null, run: deleteCategory },
  };
  const mutation = Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
  if (!mutation) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
  if (mutation.permission) {
    const perm = await requirePermission(serviceClient, callerId, ENTITY, mutation.permission);
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
  }
  return mutation.run();
  }));
