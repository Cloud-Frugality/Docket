import { internalError, jsonResponse } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import type { ServiceClient } from "../_shared/service-client.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { isUuid } from "../_shared/validation.ts";
import { callerTeams, requirePermission, type AccessAction } from "../_shared/permissions.ts";
import { appToday } from "../_shared/app-date.ts";
import { effectiveCurrency, loadOrgLocale, switchedOffError } from "../_shared/organisation-locale.ts";
import { CURRENCY_SYMBOLS } from "../_shared/vocabularies.ts";
import { entityOf } from "../_shared/legal-entities.ts";
import { addressBlock } from "../_shared/engagement-rules.ts";
import { approvalStandings, openStep } from "../_shared/approval-context.ts";
import { dashboardNumbers, nextDay, zoneDayStartUtc } from "../_shared/document-dashboard.ts";
import { selectAllRows, selectForIds } from "../_shared/paging.ts";
import { canSeeTemplate, type FieldDef, type Section } from "../_shared/template-rules.ts";
import {
  canSeeDocument,
  DEFAULT_REFERENCE_PATTERN,
  draftDeleteError,
  drawTables,
  type FieldValue,
  formatDay,
  formatReference,
  formFields,
  GENERATED_DOCUMENT_STATUSES,
  materialiseSections,
  normalizeFieldValues,
  sequenceScope,
} from "../_shared/document-generation.ts";

// Documents generated from templates. Creating one fills a published template
// version's placeholders from the form and the record, and writes the draft
// with its sections. Who sees one is its team's business (canSeeDocument), on
// top of the Documents access role.
const ENTITY = "Documents";
const MAX_PAGE = 100;

const LIST_COLUMNS =
  "id, team_id, title, reference_number, status, currency, created_by, created_at, updated_at, client_id, engagement_id, teams(name), clients(name, archived_at), engagements(name, archived_at), document_categories(name), templates(name)";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const addressOf = (e: { addressLine1: string; addressLine2: string; city: string; province: string; postalCode: string }) =>
  ({ line1: e.addressLine1, line2: e.addressLine2, city: e.city, province: e.province, postalCode: e.postalCode });
const nameOf = (embed: unknown) => str((embed as { name?: unknown } | null)?.name);
const archived = (embed: unknown) => typeof (embed as { archived_at?: unknown } | null)?.archived_at === "string";

function summaryOf(d: Record<string, unknown>, names: Map<string, string>) {
  return {
    id: str(d.id),
    teamId: str(d.team_id),
    teamName: nameOf(d.teams),
    title: str(d.title),
    referenceNumber: str(d.reference_number),
    status: str(d.status),
    currency: str(d.currency),
    clientId: typeof d.client_id === "string" ? d.client_id : null,
    clientName: nameOf(d.clients),
    engagementId: typeof d.engagement_id === "string" ? d.engagement_id : null,
    engagementName: nameOf(d.engagements),
    // Its client or engagement was archived, so the page dims it.
    recordArchived: archived(d.clients) || archived(d.engagements),
    categoryName: nameOf(d.document_categories),
    templateName: nameOf(d.templates),
    createdBy: typeof d.created_by === "string" ? d.created_by : null,
    createdByDisplayName: typeof d.created_by === "string" ? (names.get(d.created_by) ?? "Unknown") : "-",
    createdAtUtc: str(d.created_at),
    updatedAtUtc: str(d.updated_at),
  };
}

/** A template's latest published version, as the form needs it. */
async function publishedVersion(serviceClient: ServiceClient, templateId: string, version: number) {
  const { data, error } = await serviceClient
    .from("template_versions").select("id, body, fields").eq("template_id", templateId).eq("version", version).maybeSingle();
  if (error || !data) return null;
  return { id: str(data.id), sections: (data.body ?? []) as Section[], fields: (data.fields ?? []) as FieldDef[] };
}

/** One legal entity's details, or null. */
async function entityById(serviceClient: ServiceClient, id: unknown) {
  if (typeof id !== "string" || !id) return null;
  const { data } = await serviceClient.from("legal_entities").select("*").eq("id", id).maybeSingle();
  return data ? entityOf(data) : null;
}

/** A side's default entity: ours when clientId is null. */
async function defaultEntity(serviceClient: ServiceClient, clientId: string | null) {
  const q = serviceClient.from("legal_entities").select("*").eq("is_default", true).eq("is_active", true);
  const { data } = await (clientId ? q.eq("client_id", clientId) : q.is("client_id", null)).limit(1).maybeSingle();
  return data ? entityOf(data) : null;
}

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
  const teams = await callerTeams(serviceClient, callerId);

  // Reads
  if (request.method === "GET") {
    const perm = await requirePermission(serviceClient, callerId, ENTITY, "read");
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
    const url = new URL(request.url);
    const params = url.searchParams;
    const resource = params.get("resource");
    // Only the documents the caller can see: All on Documents sees their
    // teams', Own the ones they created.
    // deno-lint-ignore no-explicit-any
    const visible = (q: any) => {
      if (teams.globalAdmin) return q;
      return perm.level >= 2 && teams.teamIds.length
        ? q.or(`team_id.in.(${teams.teamIds.join(",")}),created_by.eq.${callerId}`)
        : q.eq("created_by", callerId);
    };

    // The published templates a new document in this team can use. From an
    // engagement, only those for its type or for any type.
    if (resource === "templates") {
      const teamId = params.get("teamId") ?? "";
      if (!isUuid(teamId)) return jsonResponse({ error: "A valid team id is required." }, request, 400);
      const engagementTypeId = params.get("engagementTypeId") ?? "";
      let q = serviceClient
        .from("templates")
        .select("id, name, description, scope, team_id, engagement_type_id, requires_client, requires_engagement, current_version, document_categories(name)")
        .eq("status", "published")
        .or(`scope.eq.organisation,team_id.eq.${teamId}`)
        .order("name");
      if (isUuid(engagementTypeId)) q = q.or(`engagement_type_id.is.null,engagement_type_id.eq.${engagementTypeId}`);
      const { data, error } = await q;
      if (error) return internalError(request, error, "templates");
      // A template that needs a client or engagement can't be used while those are off.
      const locale = await loadOrgLocale(serviceClient);
      const visible = (data ?? []).filter((t) =>
        !switchedOffError(locale, { client: t.requires_client === true, engagement: t.requires_engagement === true }) &&
        canSeeTemplate(teams, { scope: str(t.scope), team_id: typeof t.team_id === "string" ? t.team_id : null })
      );
      return jsonResponse({
        templates: visible.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          scope: t.scope,
          categoryName: nameOf(t.document_categories),
          engagementTypeId: t.engagement_type_id,
          requiresClient: t.requires_client === true,
          requiresEngagement: t.requires_engagement === true,
          version: t.current_version,
        })),
      }, request);
    }

    // What the form asks for: the latest version's fields, and the sections
    // the author can switch on or off.
    if (resource === "form") {
      const templateId = params.get("templateId") ?? "";
      if (!isUuid(templateId)) return jsonResponse({ error: "A valid template id is required." }, request, 400);
      const { data: t } = await serviceClient
        .from("templates").select("id, scope, team_id, status, current_version").eq("id", templateId).maybeSingle();
      if (!t || t.status !== "published" || !canSeeTemplate(teams, { scope: str(t.scope), team_id: t.team_id ?? null })) {
        return jsonResponse({ error: "Template not found." }, request, 404);
      }
      const version = await publishedVersion(serviceClient, templateId, Number(t.current_version));
      if (!version) return jsonResponse({ error: "Unable to load the template version." }, request, 500);
      return jsonResponse({
        version: t.current_version,
        fields: formFields(version.fields),
        sections: version.sections.map((s) => ({
          key: s.key,
          title: s.title,
          editMode: s.edit_mode,
          defaultIncluded: s.default_included,
          includeIf: s.include_if,
        })),
      }, request);
    }

    // One document with its sections.
    if (resource === "document") {
      const documentId = params.get("documentId") ?? "";
      if (!isUuid(documentId)) return jsonResponse({ error: "A valid document id is required." }, request, 400);
      const { data: doc, error } = await serviceClient
        .from("documents").select(`${LIST_COLUMNS}, field_values, our_entity, client_entity, template_version_id`).eq("id", documentId).maybeSingle();
      if (error) return internalError(request, error, "document");
      if (!doc) return jsonResponse({ error: "Document not found." }, request, 404);
      // Someone who may approve it sees it, even from outside its team.
      if (!canSeeDocument(teams, perm.level, callerId, { team_id: str(doc.team_id), created_by: doc.created_by ?? null })) {
        let open: Awaited<ReturnType<typeof openStep>> = null;
        try {
          open = await openStep(serviceClient, callerId, teams, documentId);
        } catch (err) {
          return internalError(request, err, "approval");
        }
        if (!open?.standing.right.ok) return jsonResponse({ error: "Document not found." }, request, 404);
      }
      const { data: sections, error: sectionErr } = await serviceClient
        .from("document_sections")
        .select("id, template_section_key, sort_order, title, original_text, current_text, edit_mode, is_included, unlocked_by, unlocked_at, unlock_reason")
        .eq("document_id", documentId)
        .order("sort_order");
      if (sectionErr) return internalError(request, sectionErr, "document sections");
      const names = await buildDisplayNameMap(
        serviceClient,
        [...new Set([str(doc.created_by), ...(sections ?? []).map((s) => str(s.unlocked_by))].filter(Boolean))],
      );
      // Tables stay placeholders in the text until rendering; drawn here for reading.
      const [{ data: version }, locale] = await Promise.all([
        serviceClient.from("template_versions").select("fields").eq("id", str(doc.template_version_id)).maybeSingle(),
        loadOrgLocale(serviceClient),
      ]);
      const versionFields = (version?.fields ?? []) as FieldDef[];
      const settings = { dateFormat: locale.dateFormat, currencySymbol: CURRENCY_SYMBOLS[str(doc.currency)] ?? str(doc.currency) };
      const values = (doc.field_values ?? {}) as Record<string, FieldValue>;
      return jsonResponse({
        document: {
          ...summaryOf(doc, names),
          ourEntity: doc.our_entity,
          clientEntity: doc.client_entity,
          canDelete: draftDeleteError(teams, callerId, { team_id: str(doc.team_id), created_by: doc.created_by ?? null, status: str(doc.status) }) === null,
        },
        sections: (sections ?? []).map((s) => ({
          id: s.id,
          key: s.template_section_key,
          title: s.title,
          text: s.current_text,
          // As the template filled it, so an approver can see what changed.
          originalText: s.original_text,
          displayText: drawTables(str(s.current_text), versionFields, values, settings),
          editMode: s.edit_mode,
          isIncluded: s.is_included,
          unlockedByDisplayName: typeof s.unlocked_by === "string" ? (names.get(s.unlocked_by) ?? "Unknown") : null,
          unlockedAtUtc: s.unlocked_at,
          unlockReason: s.unlock_reason,
        })),
      }, request);
    }

    // What the Documents filters can offer: the teams, clients, engagements,
    // types, categories and authors of the documents the caller can see.
    if (resource === "facets") {
      const { data, error } = await selectAllRows(() =>
        visible(serviceClient.from("documents").select(
          "team_id, client_id, engagement_id, document_category_id, created_by, teams(name), clients(name), engagements(name, engagement_type_id, engagement_types(name)), document_categories(name)",
        )).order("id")
      );
      if (error) return internalError(request, error, "document facets");
      const names = await buildDisplayNameMap(serviceClient, [...new Set(data.map((d) => str(d.created_by)).filter(Boolean))]);
      const collect = (pick: (d: Record<string, unknown>) => [string, string] | null) => {
        const seen = new Map<string, string>();
        for (const d of data) {
          const pair = pick(d);
          if (pair && pair[0]) seen.set(pair[0], pair[1]);
        }
        return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
      };
      const engagement = (d: Record<string, unknown>) => d.engagements as Record<string, unknown> | null;
      return jsonResponse({
        teams: collect((d) => [str(d.team_id), nameOf(d.teams)]),
        clients: collect((d) => (d.client_id ? [str(d.client_id), nameOf(d.clients)] : null)),
        engagements: collect((d) => (d.engagement_id ? [str(d.engagement_id), nameOf(d.engagements)] : null)),
        engagementTypes: collect((d) => {
          const e = engagement(d);
          return e?.engagement_type_id ? [str(e.engagement_type_id), nameOf(e.engagement_types)] : null;
        }),
        categories: collect((d) => (d.document_category_id ? [str(d.document_category_id), nameOf(d.document_categories)] : null)),
        authors: collect((d) => (d.created_by ? [str(d.created_by), names.get(str(d.created_by)) ?? "Unknown"] : null)),
      }, request);
    }

    // The Home dashboard: the caller's documents by status, started per month
    // by category, days to approval, what waits on them, and the current
    // team's latest.
    if (resource === "dashboard") {
      const locale = await loadOrgLocale(serviceClient);
      const { data: docs, error } = await selectAllRows(() =>
        visible(serviceClient.from("documents").select("id, status, created_at, document_categories(name)")).order("id")
      );
      if (error) return internalError(request, error, "dashboard documents");
      const approvedIds = docs.filter((d) => d.status === "approved" || d.status === "final" || d.status === "superseded").map((d) => str(d.id));
      const { data: signOffs, error: signErr } = await selectForIds(approvedIds, (chunk) =>
        serviceClient.from("approvals").select("document_id, decided_at").eq("step", "value").eq("decision", "approved").in("document_id", chunk).order("id")
      );
      if (signErr) return internalError(request, signErr, "dashboard approvals");
      // The latest sign-off counts, should a document have been approved twice.
      const approvedAt = new Map<string, string>();
      for (const a of signOffs) {
        const prev = approvedAt.get(str(a.document_id));
        if (!prev || str(a.decided_at) > prev) approvedAt.set(str(a.document_id), str(a.decided_at));
      }
      const numbers = dashboardNumbers(
        docs.map((d) => ({ id: str(d.id), status: str(d.status), category: nameOf(d.document_categories) || "Uncategorised", created_at: str(d.created_at) })),
        approvedAt,
        appToday(new Date(), locale.timeZone),
        locale.timeZone,
      );

      // Waiting on the caller, from any team: approvers can sit outside it.
      const { data: pending, error: pendingErr } = await selectAllRows(() =>
        serviceClient.from("approvals")
          .select("step, documents!inner(id, team_id, created_by, currency, field_values, template_version_id, status)")
          .eq("decision", "pending").eq("documents.status", "in_review").order("id")
      );
      if (pendingErr) return internalError(request, pendingErr, "dashboard pending");
      const waiting = pending.map((p) => {
        const d = p.documents as Record<string, unknown>;
        return {
          id: str(d.id),
          team_id: str(d.team_id),
          created_by: typeof d.created_by === "string" ? d.created_by : null,
          currency: str(d.currency),
          field_values: (d.field_values ?? {}) as Record<string, unknown>,
          template_version_id: str(d.template_version_id),
          step: str(p.step) as "content" | "value",
        };
      });
      let standings;
      try {
        standings = await approvalStandings(serviceClient, callerId, teams, waiting);
      } catch (err) {
        return internalError(request, err, "dashboard standings");
      }
      const mine = waiting.filter((w) => standings.get(w.id)?.right.ok);
      const stepOf = new Map(mine.map((w) => [w.id, w.step]));

      const teamId = params.get("teamId") ?? "";
      const [awaitingRows, recentRows] = await Promise.all([
        mine.length
          ? serviceClient.from("documents").select(LIST_COLUMNS).in("id", mine.map((w) => w.id)).order("submitted_at")
          : Promise.resolve({ data: [], error: null }),
        isUuid(teamId)
          ? visible(serviceClient.from("documents").select(LIST_COLUMNS)).eq("team_id", teamId).order("updated_at", { ascending: false }).limit(6)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const listErr = awaitingRows.error ?? recentRows.error;
      if (listErr) return internalError(request, listErr, "dashboard lists");
      const rows = [...(awaitingRows.data ?? []), ...(recentRows.data ?? [])] as Record<string, unknown>[];
      const names = await buildDisplayNameMap(serviceClient, [...new Set(rows.map((r) => str(r.created_by)).filter(Boolean))]);
      return jsonResponse({
        ...numbers,
        awaitingMe: ((awaitingRows.data ?? []) as Record<string, unknown>[]).map((r) => ({ ...summaryOf(r, names), step: stepOf.get(str(r.id)) })),
        recent: ((recentRows.data ?? []) as Record<string, unknown>[]).map((r) => summaryOf(r, names)),
      }, request);
    }

    // Default: a page of the documents the caller can see, newest first.
    const offset = Math.max(0, Number.parseInt(params.get("offset") ?? "0", 10) || 0);
    const limit = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(params.get("limit") ?? "24", 10) || 24));
    let q = visible(serviceClient.from("documents").select(LIST_COLUMNS, { count: "exact" }));
    const ids = (key: string) => (params.get(key) ?? "").split(",").filter(isUuid);
    const teamIds = ids("teamIds");
    if (teamIds.length) q = q.in("team_id", teamIds);
    if (ids("clientIds").length) q = q.in("client_id", ids("clientIds"));
    if (ids("engagementIds").length) q = q.in("engagement_id", ids("engagementIds"));
    if (ids("categoryIds").length) q = q.in("document_category_id", ids("categoryIds"));
    if (ids("authorIds").length) q = q.in("created_by", ids("authorIds"));
    // A document's type is its engagement's.
    if (ids("engagementTypeIds").length) {
      const { data: typed, error: typeErr } = await selectAllRows(() =>
        serviceClient.from("engagements").select("id").in("engagement_type_id", ids("engagementTypeIds")).order("id")
      );
      if (typeErr) return internalError(request, typeErr, "engagement types");
      q = q.in("engagement_id", typed.length ? typed.map((e) => str(e.id)) : ["00000000-0000-0000-0000-000000000000"]);
    }
    // Days run in the organisation's time zone.
    const day = (key: string) => (/^\d{4}-\d{2}-\d{2}$/.test(params.get(key) ?? "") ? params.get(key)! : "");
    if (day("from") || day("to")) {
      const { timeZone } = await loadOrgLocale(serviceClient);
      if (day("from")) q = q.gte("created_at", zoneDayStartUtc(day("from"), timeZone));
      if (day("to")) q = q.lt("created_at", zoneDayStartUtc(nextDay(day("to")), timeZone));
    }
    const clientId = params.get("clientId") ?? "";
    if (isUuid(clientId)) q = q.eq("client_id", clientId);
    const engagementId = params.get("engagementId") ?? "";
    if (isUuid(engagementId)) q = q.eq("engagement_id", engagementId);
    const statuses = (params.get("statuses") ?? "").split(",").filter((s) => (GENERATED_DOCUMENT_STATUSES as readonly string[]).includes(s));
    if (statuses.length) q = q.in("status", statuses);
    // PostgREST's or() gives commas, brackets and quotes meaning, so they're dropped.
    const search = (params.get("search") ?? "").replace(/[,()"'\\*%:]/g, " ").trim().slice(0, 100);
    // Part of a title or reference matches as typed; words also match anywhere in the text.
    if (search) q = q.or(`title.ilike.*${search}*,reference_number.ilike.*${search}*,search_vector.wfts(english).${search}`);
    const { data, error, count } = await q.order("created_at", { ascending: false }).order("id").range(offset, offset + limit - 1);
    if (error) return internalError(request, error, "documents");
    const rows = (data ?? []) as Record<string, unknown>[];
    const names = await buildDisplayNameMap(serviceClient, rows.map((r) => str(r.created_by)).filter(Boolean));
    return jsonResponse({ documents: rows.map((r) => summaryOf(r, names)), total: count ?? rows.length }, request);
  }

  // Mutations
  const allowed = await takeRateLimitToken(serviceClient, `generated-documents:${callerId}`, 60, 1);
  if (!allowed) return jsonResponse(RATE_LIMIT_RESPONSE, request, 429);
  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";
  const bad = (error: string, status = 400) => jsonResponse({ error }, request, status);

  const createDocument = async (): Promise<Response> => {
    const templateId = str(payload.templateId);
    const clientId = str(payload.clientId) || null;
    const engagementId = str(payload.engagementId) || null;
    if (!isUuid(templateId)) return bad("Pick a template.");
    if ((clientId && !isUuid(clientId)) || (engagementId && !isUuid(engagementId))) return bad("Invalid client or engagement.");
    const title = str(payload.title).trim();
    if (!title || title.length > 200) return bad("A title of 200 characters or fewer is required.");
    const locale = await loadOrgLocale(serviceClient);
    const off = switchedOffError(locale, { client: !!clientId, engagement: !!engagementId });
    if (off) return bad(off);

    const { data: template } = await serviceClient
      .from("templates")
      .select("id, name, scope, team_id, status, current_version, engagement_type_id, requires_client, requires_engagement, document_category_id, document_categories(code)")
      .eq("id", templateId)
      .maybeSingle();
    if (!template || template.status !== "published" || !canSeeTemplate(teams, { scope: str(template.scope), team_id: template.team_id ?? null })) {
      return bad("That template isn't published or isn't yours to use.", 404);
    }
    if (template.requires_client && !clientId) return bad("This template needs a client.");
    if (template.requires_engagement && !engagementId) return bad("This template needs an engagement.");

    // The client and engagement, live and belonging together. A document
    // started from an engagement belongs to the engagement's team.
    const client = clientId
      ? (await serviceClient.from("clients").select("id, name, short_name, archived_at").eq("id", clientId).maybeSingle()).data
      : null;
    if (clientId && (!client || client.archived_at)) return bad("That client doesn't exist or is archived.");
    const engagement = engagementId
      ? (await serviceClient
        .from("engagements").select("id, name, client_id, team_id, engagement_type_id, our_entity_id, client_entity_id, archived_at")
        .eq("id", engagementId).maybeSingle()).data
      : null;
    if (engagementId && (!engagement || engagement.archived_at)) return bad("That engagement doesn't exist or is archived.");
    if (engagement && engagement.client_id !== clientId) return bad("That engagement isn't this client's.");
    if (engagement && template.engagement_type_id && template.engagement_type_id !== engagement.engagement_type_id) {
      return bad("That template is for a different engagement type.");
    }
    const teamId = engagement ? str(engagement.team_id) : str(payload.teamId);
    if (!isUuid(teamId)) return bad("Pick a team.");
    if (!teams.globalAdmin && !teams.teamIds.includes(teamId)) return bad("You can only create documents in your own teams.", 403);
    if (template.scope === "team" && template.team_id !== teamId) return bad("That template belongs to another team.");
    const { data: team } = await serviceClient
      .from("teams").select("id, is_active, organisation_id, reference_prefix, reference_pattern, default_currency, default_entity_id")
      .eq("id", teamId).maybeSingle();
    if (!team) return bad("That team doesn't exist.");
    if (team.is_active === false) return bad("That team is inactive.");

    const version = await publishedVersion(serviceClient, templateId, Number(template.current_version));
    if (!version) return jsonResponse({ error: "Unable to load the template version." }, request, 500);
    const values = normalizeFieldValues(version.fields, payload.values);
    if (!values.ok) return bad(values.error);
    const toggles = (payload.sections && typeof payload.sections === "object" ? payload.sections : {}) as Record<string, unknown>;
    const included: Record<string, boolean> = {};
    for (const s of version.sections) {
      if (s.edit_mode === "removable") included[s.key] = typeof toggles[s.key] === "boolean" ? (toggles[s.key] as boolean) : s.default_included;
    }

    // Currency: what was asked for, else the team's, else the organisation's,
    // and the organisation's alone while locked.
    const currency = effectiveCurrency(str(payload.currency) || str(team.default_currency), locale);
    const today = appToday(new Date(), locale.timeZone);

    // Our entity: the engagement's, else the team's default, else the
    // organisation's. The client's: the engagement's, else its default.
    const ourEntity = (await entityById(serviceClient, engagement?.our_entity_id))
      ?? (await entityById(serviceClient, team.default_entity_id))
      ?? (await defaultEntity(serviceClient, null));
    const clientEntity = client
      ? (await entityById(serviceClient, engagement?.client_entity_id)) ?? (await defaultEntity(serviceClient, client.id))
      : null;

    // The reference number, from the team's pattern.
    const pattern = str(team.reference_pattern) || DEFAULT_REFERENCE_PATTERN;
    const categoryCode = str((template.document_categories as { code?: unknown } | null)?.code);
    const year = Number(today.slice(0, 4));
    const scope = sequenceScope(pattern, { category: categoryCode, year });
    const { data: seq, error: seqErr } = await serviceClient.rpc("next_document_number", {
      p_team_id: teamId,
      p_category_code: scope.category,
      p_year: scope.year,
    });
    if (seqErr) return internalError(request, seqErr, "document number");
    const reference = formatReference(pattern, {
      prefix: str(team.reference_prefix),
      client: client ? str(client.short_name) || str(client.name) : "",
      category: categoryCode,
      year,
      seq: Number(seq),
    });

    const builtins: Record<string, string> = {
      client_name: client ? str(client.name) : "",
      client_registered_name: clientEntity?.registeredName || (client ? str(client.name) : ""),
      client_registration_number: clientEntity?.registrationNumber ?? "",
      client_tax_number: clientEntity?.taxNumber ?? "",
      client_address: clientEntity ? addressBlock(addressOf(clientEntity)) : "",
      client_city: clientEntity?.city ?? "",
      client_province: clientEntity?.province ?? "",
      client_postal_code: clientEntity?.postalCode ?? "",
      our_registered_name: ourEntity?.registeredName ?? "",
      our_registration_number: ourEntity?.registrationNumber ?? "",
      our_tax_number: ourEntity?.taxNumber ?? "",
      our_address: ourEntity ? addressBlock(addressOf(ourEntity)) : "",
      our_city: ourEntity?.city ?? "",
      our_province: ourEntity?.province ?? "",
      our_postal_code: ourEntity?.postalCode ?? "",
      engagement_name: engagement ? str(engagement.name) : "",
      reference_number: reference,
      document_date: formatDay(today, locale.dateFormat),
    };
    const sections = materialiseSections(version.sections, version.fields, values.value, included, builtins, {
      dateFormat: locale.dateFormat,
      currencySymbol: CURRENCY_SYMBOLS[currency] ?? currency,
    });

    const { data: id, error } = await serviceClient.rpc("create_document", {
      p_document: {
        organisation_id: team.organisation_id,
        team_id: teamId,
        template_id: templateId,
        template_version_id: version.id,
        client_id: clientId,
        engagement_id: engagementId,
        document_category_id: template.document_category_id,
        title,
        reference_number: reference,
        currency,
        field_values: values.value,
        included_sections: included,
        our_entity: ourEntity,
        client_entity: clientEntity,
        created_by: callerId,
      },
      p_sections: sections,
    });
    if (error) return internalError(request, error, "create document");
    return jsonResponse({ message: `${reference} created.`, id, referenceNumber: reference }, request);
  };

  const deleteDraft = async (): Promise<Response> => {
    const documentId = str(payload.documentId);
    if (!isUuid(documentId)) return bad("A valid document id is required.");
    const { data: doc } = await serviceClient.from("documents").select("id, team_id, created_by, status").eq("id", documentId).maybeSingle();
    if (!doc) return bad("Document not found.", 404);
    const refusal = draftDeleteError(teams, callerId, { team_id: str(doc.team_id), created_by: doc.created_by ?? null, status: str(doc.status) });
    if (refusal) return bad(refusal, 403);
    const { error } = await serviceClient.from("documents").delete().eq("id", documentId).eq("status", "draft");
    if (error) return internalError(request, error, "delete document");
    return jsonResponse({ message: "Draft deleted." }, request);
  };

  // One table binds each mutation to its permission on Documents; the team
  // rules run inside the handlers.
  const MUTATIONS: Record<string, { permission: AccessAction; run: () => Promise<Response> }> = {
    create: { permission: "write", run: createDocument },
    delete_draft: { permission: "delete", run: deleteDraft },
  };
  const mutation = Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
  if (!mutation) return bad(`Unknown action: ${action}`);
  const perm = await requirePermission(serviceClient, callerId, ENTITY, mutation.permission);
  if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
  return mutation.run();
  }));
