import { internalError, jsonResponse } from "../_shared/http.ts";
import { isUniqueViolation, isUuid } from "../_shared/validation.ts";
import { engagementsFor } from "../_shared/document-access-load.ts";
import { selectAllRows } from "../_shared/paging.ts";
import { idList } from "../_shared/list-links.ts";
import { cleanTeamDetails, MAX_BUSINESS_UNIT } from "../_shared/team-rules.ts";
import { GLOBAL_ONLY, type TeamContext, theOrganisation } from "./context.ts";

// The lists global admins keep: engagement types and business units.

// Business units: every signed-in user reads them, with how many teams
// sit in each.
export async function readBusinessUnits(ctx: TeamContext): Promise<Response> {
  const { request, serviceClient } = ctx;
  const { data: units, error: unitErr } = await selectAllRows(() =>
    serviceClient.from("business_units").select("id, name, is_active").order("sort_order").order("id")
  );
  if (unitErr) return internalError(request, unitErr, "business units");
  const { data: teamUnits, error: useErr } = await selectAllRows(() =>
    serviceClient.from("teams").select("business_unit_id").not("business_unit_id", "is", null).order("id")
  );
  if (useErr) return internalError(request, useErr, "business unit use");
  const counts = new Map<string, number>();
  for (const t of teamUnits) counts.set(String(t.business_unit_id), (counts.get(String(t.business_unit_id)) ?? 0) + 1);
  return jsonResponse({
    units: units.map((u) => ({ id: u.id, name: u.name, isActive: u.is_active, teamCount: counts.get(String(u.id)) ?? 0 })),
  }, request);
}

// Engagement types: every signed-in user reads them (the engagement and
// forms offer them), with how many of the engagements they see use each.
export async function readEngagementTypes(ctx: TeamContext): Promise<Response> {
  const { request, serviceClient, callerId } = ctx;
  const { data: types, error: typeErr } = await selectAllRows(() =>
    serviceClient.from("engagement_types").select("id, name, sort_order, is_active").order("sort_order").order("id")
  );
  if (typeErr) return internalError(request, typeErr, "engagement types");
  // Counted over the engagements the caller sees.
  const { data: uses, error: useErr } = await selectAllRows(() =>
    engagementsFor(serviceClient, callerId, "id, engagement_type_id").is("archived_at", null).order("id")
  );
  if (useErr) return internalError(request, useErr, "engagement type use");
  const counts = new Map<string, number>();
  for (const u of uses) counts.set(String(u.engagement_type_id), (counts.get(String(u.engagement_type_id)) ?? 0) + 1);
  // The business units each is offered to; none means all.
  const { data: links, error: linkErr } = await selectAllRows(() =>
    serviceClient.from("engagement_type_business_units").select("engagement_type_id, business_unit_id").order("engagement_type_id").order("business_unit_id")
  );
  if (linkErr) return internalError(request, linkErr, "engagement type units");
  return jsonResponse({
    types: types.map((t) => ({
      id: t.id,
      name: t.name,
      sortOrder: t.sort_order,
      isActive: t.is_active,
      engagementCount: counts.get(String(t.id)) ?? 0,
      businessUnitIds: links.filter((l) => l.engagement_type_id === t.id).map((l) => String(l.business_unit_id)),
    })),
  }, request);
}

// Engagement types: global admins keep the list. A type in use is switched off
// rather than deleted, so no engagement loses its type.
const typeDetails = (ctx: TeamContext) => {
  const { payload } = ctx;
  const details = cleanTeamDetails(payload.name, "", "engagement type");
  if ("error" in details) return details;
  const sortOrder = payload.sortOrder === undefined ? undefined : Number(payload.sortOrder);
  if (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000)) {
    return { error: "sortOrder must be a whole number from 0 to 10000." };
  }
  const unitIds = idList(payload.businessUnitIds);
  if (!unitIds) return { error: "Business units must be a list of business units." };
  return { ...details, sortOrder, unitIds };
};

// Saved with the type; a unit that has since gone refuses the lot.
const saveTypeUnits = async (ctx: TeamContext, typeId: string, unitIds: string[]): Promise<Response | null> => {
  const { request, serviceClient } = ctx;
  const { error } = await serviceClient.rpc("replace_engagement_type_units", { p_type_id: typeId, p_unit_ids: unitIds });
  if (!error) return null;
  if (error.code === "23503") return jsonResponse({ error: "One of those business units no longer exists." }, request, 400);
  return internalError(request, error, "engagement type units");
};

export const createEngagementType = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const details = typeDetails(ctx);
  if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
  const { data: org, error: orgErr } = await theOrganisation(serviceClient);
  if (orgErr) return internalError(request, orgErr, "organisation");
  const { data: last } = await serviceClient
    .from("engagement_types").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await serviceClient
    .from("engagement_types")
    .insert({
      organisation_id: org.id,
      name: details.name,
      sort_order: details.sortOrder ?? (Number(last?.sort_order ?? 0) + 1),
      created_by: callerId,
    })
    .select("id")
    .single();
  if (error) {
    if (isUniqueViolation(error)) return jsonResponse({ error: "An engagement type with that name already exists." }, request, 409);
    return internalError(request, error, "engagement type insert");
  }
  const unitsRefused = await saveTypeUnits(ctx, String(data.id), details.unitIds);
  if (unitsRefused) return unitsRefused;
  await history({ action: "setting_saved", targetKind: "engagement_type", targetId: data.id, detail: { name: details.name, businessUnitIds: details.unitIds } });
  return jsonResponse({ message: "Engagement type created.", id: data.id }, request);
};

export const updateEngagementType = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const typeId = typeof payload.typeId === "string" ? payload.typeId : "";
  if (!isUuid(typeId)) return jsonResponse({ error: "A valid engagement type id is required." }, request, 400);
  const details = typeDetails(ctx);
  if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
  const update: Record<string, unknown> = {
    name: details.name,
    updated_at: new Date().toISOString(),
    updated_by: callerId,
  };
  // Not sent, it stays as it is: a rename must not switch a type back on.
  if ("isActive" in payload) update.is_active = payload.isActive !== false;
  if (details.sortOrder !== undefined) update.sort_order = details.sortOrder;
  const { data, error } = await serviceClient.from("engagement_types").update(update).eq("id", typeId).select("id");
  if (error) {
    if (isUniqueViolation(error)) return jsonResponse({ error: "An engagement type with that name already exists." }, request, 409);
    return internalError(request, error, "engagement type update");
  }
  if ((data ?? []).length === 0) return jsonResponse({ error: "Engagement type not found." }, request, 404);
  const unitsRefused = await saveTypeUnits(ctx, typeId, details.unitIds);
  if (unitsRefused) return unitsRefused;
  await history({
    action: "setting_saved",
    targetKind: "engagement_type",
    targetId: typeId,
    detail: { name: details.name, ...("isActive" in payload ? { isActive: payload.isActive !== false } : {}), businessUnitIds: details.unitIds },
  });
  return jsonResponse({ message: "Engagement type updated." }, request);
};

// Business units: global admins keep the list. One in use is switched off
// rather than deleted, so no team loses its unit.
const unitName = (ctx: TeamContext): { name: string } | { error: string } => {
  const { payload } = ctx;
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!name) return { error: "A business unit name is required." };
  if (name.length > MAX_BUSINESS_UNIT) return { error: `Business unit name must be ${MAX_BUSINESS_UNIT} characters or fewer.` };
  return { name };
};

export const createBusinessUnit = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const details = unitName(ctx);
  if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
  const { data: org, error: orgErr } = await theOrganisation(serviceClient);
  if (orgErr) return internalError(request, orgErr, "organisation");
  const { data: last } = await serviceClient
    .from("business_units").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await serviceClient
    .from("business_units")
    .insert({ organisation_id: org.id, name: details.name, sort_order: Number(last?.sort_order ?? 0) + 1, created_by: callerId })
    .select("id")
    .single();
  if (error) {
    if (isUniqueViolation(error)) return jsonResponse({ error: "A business unit with that name already exists." }, request, 409);
    return internalError(request, error, "business unit insert");
  }
  await history({ action: "setting_saved", targetKind: "business_unit", targetId: data.id, detail: { name: details.name } });
  return jsonResponse({ message: "Business unit created.", id: data.id }, request);
};

export const updateBusinessUnit = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const unitId = typeof payload.unitId === "string" ? payload.unitId : "";
  if (!isUuid(unitId)) return jsonResponse({ error: "A valid business unit id is required." }, request, 400);
  const details = unitName(ctx);
  if ("error" in details) return jsonResponse({ error: details.error }, request, 400);
  // Not sent, it stays as it is: a rename must not switch a unit back on.
  const active = "isActive" in payload ? { is_active: payload.isActive !== false } : {};
  const { data, error } = await serviceClient
    .from("business_units")
    .update({ name: details.name, ...active, updated_at: new Date().toISOString(), updated_by: callerId })
    .eq("id", unitId)
    .select("id");
  if (error) {
    if (isUniqueViolation(error)) return jsonResponse({ error: "A business unit with that name already exists." }, request, 409);
    return internalError(request, error, "business unit update");
  }
  if ((data ?? []).length === 0) return jsonResponse({ error: "Business unit not found." }, request, 404);
  await history({ action: "setting_saved", targetKind: "business_unit", targetId: unitId, detail: { name: details.name, ...active } });
  return jsonResponse({ message: "Business unit updated." }, request);
};

// Deleting works only on an entry nothing uses: the database refuses the
// rest, and those are switched off instead.
const deleteListEntry = async (ctx: TeamContext, table: "business_units" | "engagement_types", id: unknown, noun: string): Promise<Response> => {
  const { request, serviceClient, globalAdmin, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  if (!isUuid(id)) return jsonResponse({ error: `A valid ${noun} id is required.` }, request, 400);
  const { data, error } = await serviceClient.from(table).delete().eq("id", id).select("id, name");
  if (error) {
    if (error.code === "23503") return jsonResponse({ error: `This ${noun} is in use. Switch it off instead.` }, request, 409);
    return internalError(request, error, `${noun} delete`);
  }
  if ((data ?? []).length === 0) return jsonResponse({ error: "Not found." }, request, 404);
  await history({ action: "setting_deleted", targetKind: noun.replace(" ", "_"), targetId: id, detail: { name: data[0].name } });
  return jsonResponse({ message: "Deleted." }, request);
};
export const deleteBusinessUnit = (ctx: TeamContext) => deleteListEntry(ctx, "business_units", ctx.payload.unitId, "business unit");
export const deleteEngagementType = (ctx: TeamContext) => deleteListEntry(ctx, "engagement_types", ctx.payload.typeId, "engagement type");
