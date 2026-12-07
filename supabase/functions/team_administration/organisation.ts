import { internalError, jsonResponse } from "../_shared/http.ts";
import { isCountryCode, MAX_NAME, overMaxLength } from "../_shared/validation.ts";
import { LEVEL_ALL } from "../_shared/permissions.ts";
import { selectForIds } from "../_shared/paging.ts";
import { CURRENCIES, DATE_FORMATS, TIME_ZONES } from "../_shared/vocabularies.ts";
import { deleteEntity, listEntities, saveEntity } from "../_shared/legal-entities.ts";
import { forgetOrgLocale } from "../_shared/organisation-locale.ts";
import { TERM_KEYS, cleanTerm } from "../_shared/terms.ts";
import { parseBinDays, parseOpenedMonths } from "../_shared/document-rules.ts";
import { parseUploadRules, uploadMimeTypes } from "../_shared/upload-rules.ts";
import { parseChecksOff, UPLOAD_CHECKS } from "../_shared/file-inspection.ts";
import { changedKeys } from "../_shared/admin-events.ts";
import { ADMIN_ENTITY, GLOBAL_ONLY, type TeamContext, theOrganisation } from "./context.ts";

// The organisation: its settings, its upload checks, our legal entities and who its global admins are.

// How many records turning a lock on would move onto the default, for the
// confirmation. Global admins only.
export async function readLocaleDrift(ctx: TeamContext, url: URL): Promise<Response> {
  const { request, serviceClient, globalAdmin } = ctx;
  if (!globalAdmin) return jsonResponse({ error: "Only a global admin can change the organisation." }, request, 403);
  const country = (url.searchParams.get("country") ?? "").toUpperCase();
  const currency = (url.searchParams.get("currency") ?? "").toUpperCase();
  if (!isCountryCode(country) || !(CURRENCIES as readonly string[]).includes(currency)) {
    return jsonResponse({ error: "A valid country and currency are required." }, request, 400);
  }
  const { data, error } = await serviceClient.rpc("organisation_locale_drift", { p_country: country, p_currency: currency });
  if (error) return internalError(request, error, "locale drift");
  return jsonResponse({ drift: data }, request);
}

// What switching clients or engagements off would hide, for the confirmation.
export async function readModuleDrift(ctx: TeamContext): Promise<Response> {
  const { request, serviceClient, globalAdmin } = ctx;
  if (!globalAdmin) return jsonResponse({ error: "Only a global admin can change the organisation." }, request, 403);
  const { data, error } = await serviceClient.rpc("organisation_module_drift");
  if (error) return internalError(request, error, "module drift");
  return jsonResponse({ drift: data }, request);
}

// Our legal entities: every signed-in user reads them, since the forms
// offer them.
export async function readOurEntities(ctx: TeamContext): Promise<Response> {
  const { request, serviceClient } = ctx;
  const result = await listEntities(serviceClient, null);
  return jsonResponse(result.body, request, result.status);
}

// The global admins themselves, for the Organisation settings.
export async function readAdmins(ctx: TeamContext): Promise<Response> {
  const { request, serviceClient, globalAdmin } = ctx;
  if (!globalAdmin) return jsonResponse({ error: "Only a global admin can list global admins." }, request, 403);
  const { data: grants, error: grantErr } = await serviceClient
    .from("access_role_permissions")
    .select("role_id, access_roles!inner(enabled)")
    .eq("entity", ADMIN_ENTITY)
    .gte("write_level", LEVEL_ALL)
    .eq("access_roles.enabled", true);
  if (grantErr) return internalError(request, grantErr, "admin roles");
  const roleIds = Array.from(new Set<string>((grants ?? []).map((g) => String(g.role_id))));
  const { data: holders, error: holdErr } = await selectForIds(roleIds, (chunk) =>
    serviceClient.from("user_access_roles").select("user_id").in("role_id", chunk).order("user_id")
  );
  if (holdErr) return internalError(request, holdErr, "admin holders");
  const userIds = Array.from(new Set<string>(holders.map((h) => String(h.user_id))));
  const { data: people, error: peopleErr } = await selectForIds(userIds, (chunk) =>
    serviceClient.from("profiles").select("id, full_name, email").in("id", chunk).eq("status", "active").order("id")
  );
  if (peopleErr) return internalError(request, peopleErr, "admin profiles");
  const admins = people
    .map((p) => ({ personId: p.id, name: p.full_name, email: p.email }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return jsonResponse({ admins }, request);
}

export const updateOrganisation = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!name) return jsonResponse({ error: "An organisation name is required." }, request, 400);
  if (overMaxLength(name, MAX_NAME)) return jsonResponse({ error: `Name must be ${MAX_NAME} characters or fewer.` }, request, 400);
  const { data: org, error: orgErr } = await theOrganisation(serviceClient);
  if (orgErr) return internalError(request, orgErr, "organisation");
  // The default country and currency and their locks, when sent. Turning a lock
  // on moves the records that differ onto the default in the same transaction
  // (save_organisation_locale).
  const country = typeof payload.defaultCountryCode === "string" ? payload.defaultCountryCode.trim().toUpperCase() : org.default_country_code;
  const currency = typeof payload.defaultCurrency === "string" ? payload.defaultCurrency.trim().toUpperCase() : org.default_currency;
  if (!isCountryCode(country)) return jsonResponse({ error: "The default country must be a country." }, request, 400);
  if (!(CURRENCIES as readonly string[]).includes(currency)) {
    return jsonResponse({ error: `The default currency must be one of: ${CURRENCIES.join(", ")}.` }, request, 400);
  }
  const lockCountry = typeof payload.lockCountry === "boolean" ? payload.lockCountry : org.lock_country === true;
  const lockCurrency = typeof payload.lockCurrency === "boolean" ? payload.lockCurrency : org.lock_currency === true;
  const timeZone = typeof payload.timeZone === "string" ? payload.timeZone : org.time_zone;
  const dateFormat = typeof payload.dateFormat === "string" ? payload.dateFormat : org.date_format;
  if (!(TIME_ZONES as readonly string[]).includes(timeZone)) return jsonResponse({ error: "Pick a time zone from the list." }, request, 400);
  if (!(DATE_FORMATS as readonly string[]).includes(dateFormat)) return jsonResponse({ error: "Pick a date format from the list." }, request, 400);
  // An engagement always has a client, so engagements go off with clients.
  const clientsEnabled = typeof payload.clientsEnabled === "boolean" ? payload.clientsEnabled : org.clients_enabled !== false;
  const engagementsEnabled =
    clientsEnabled && (typeof payload.engagementsEnabled === "boolean" ? payload.engagementsEnabled : org.engagements_enabled !== false);
  const foldersEnabled = typeof payload.foldersEnabled === "boolean" ? payload.foldersEnabled : org.folders_enabled !== false;
  const allowSelfApproval = typeof payload.allowSelfApproval === "boolean" ? payload.allowSelfApproval : org.allow_self_approval === true;
  // On: deleting a folder with files in it sends them to the recycle bin, instead of being refused.
  const foldersDeletedWithFiles = typeof payload.foldersDeletedWithFiles === "boolean"
    ? payload.foldersDeletedWithFiles
    : org.folders_deleted_with_files === true;
  // Kept unless sent; null switches the automatic delete off.
  const binDays = payload.binRetentionDays === undefined
    ? { ok: true as const, days: typeof org.bin_retention_days === "number" ? org.bin_retention_days : null }
    : parseBinDays(payload.binRetentionDays);
  if (!binDays.ok) return jsonResponse({ error: binDays.error }, request, 400);
  // The same for how long "opened" history lines are kept; null keeps them for good.
  const openedMonths = payload.openedEventsKeepMonths === undefined
    ? { ok: true as const, months: typeof org.opened_events_keep_months === "number" ? org.opened_events_keep_months : null }
    : parseOpenedMonths(payload.openedEventsKeepMonths);
  if (!openedMonths.ok) return jsonResponse({ error: openedMonths.error }, request, 400);
  // What may be uploaded, changed only when both parts are sent.
  const upload = payload.uploadTypes === undefined || payload.uploadMaxMb === undefined
    ? null
    : parseUploadRules(payload.uploadTypes, payload.uploadMaxMb);
  if (upload && !upload.ok) return jsonResponse({ error: upload.error }, request, 400);
  // Its own words for a client and an engagement, each kept unless sent.
  const sent = (payload.terms && typeof payload.terms === "object" ? payload.terms : {}) as Record<string, unknown>;
  const terms: Record<string, string> = {};
  for (const key of TERM_KEYS) {
    if (sent[key] === undefined) continue;
    const term = cleanTerm(sent[key]);
    if ("error" in term) return jsonResponse({ error: term.error }, request, 400);
    terms[`${key}_term`] = term.value;
  }
  const settings = {
    name,
    ...terms,
    time_zone: timeZone,
    date_format: dateFormat,
    clients_enabled: clientsEnabled,
    engagements_enabled: engagementsEnabled,
    folders_enabled: foldersEnabled,
    allow_self_approval: allowSelfApproval,
    folders_deleted_with_files: foldersDeletedWithFiles,
    bin_retention_days: binDays.days,
    opened_events_keep_months: openedMonths.months,
  };
  // Its own row, what may be uploaded (the storage buckets too) and the country and currency with
  // their locks, in one transaction: all of it is saved, or none.
  const { error } = await serviceClient.rpc("save_organisation", {
    p_organisation_id: org.id,
    p_settings: settings,
    p_upload: upload?.ok ? { types: upload.rules.types, max_mb: upload.rules.maxMb, mime_types: uploadMimeTypes(upload.rules.types) } : null,
    p_country: country,
    p_lock_country: lockCountry,
    p_currency: currency,
    p_lock_currency: lockCurrency,
    p_actor: callerId,
  });
  // The settings kept by this running function are read afresh; the others catch up within half a minute.
  forgetOrgLocale();
  if (error) return internalError(request, error, "organisation save");
  const saved: Record<string, unknown> = {
    ...settings,
    default_country_code: country,
    lock_country: lockCountry,
    default_currency: currency,
    lock_currency: lockCurrency,
    ...(upload?.ok ? { upload_types: upload.rules.types, upload_max_mb: upload.rules.maxMb } : {}),
  };
  // Only what this save changed, against the organisation as it was read above.
  const was = Object.fromEntries(Object.keys(saved).map((key) => [key, (org as Record<string, unknown>)[key]]));
  await history({ action: "organisation_updated", targetKind: "organisation", targetId: org.id, detail: changedKeys(was, saved) });
  return jsonResponse({ message: "Organisation updated." }, request);
};

// POST { off }: which of the checks on an uploaded file are switched off. The whole list, each time.
export const saveUploadChecks = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const off = parseChecksOff(payload.off);
  if (!off || !Array.isArray(payload.off) || off.length !== new Set(payload.off).size) {
    return jsonResponse({ error: `The checks switched off must be a list of: ${UPLOAD_CHECKS.join(", ")}.` }, request, 400);
  }
  const { data: org, error: orgErr } = await theOrganisation(serviceClient);
  if (orgErr) return internalError(request, orgErr, "organisation");
  const { error } = await serviceClient
    .from("organisations")
    .update({ upload_checks_off: off, updated_at: new Date().toISOString(), updated_by: callerId })
    .eq("id", org.id);
  if (error) return internalError(request, error, "upload checks");
  await history({
    action: "upload_checks_saved",
    targetKind: "organisation",
    targetId: org.id,
    detail: { from: parseChecksOff(org.upload_checks_off) ?? [], to: off },
  });
  return jsonResponse({ message: "Upload security saved." }, request);
};

// Our legal entities: global admins keep the list.
export const saveOurEntity = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, callerId, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const result = await saveEntity(serviceClient, null, payload, callerId);
  if (result.status === 200) {
    await history({
      action: "setting_saved",
      targetKind: "legal_entity",
      targetId: typeof result.body.id === "string" ? result.body.id : null,
      detail: { registeredName: typeof payload.registeredName === "string" ? payload.registeredName.trim() : null },
    });
  }
  return jsonResponse(result.body, request, result.status);
};

export const deleteOurEntity = async (ctx: TeamContext): Promise<Response> => {
  const { request, serviceClient, globalAdmin, payload, history } = ctx;
  if (!globalAdmin) return jsonResponse({ error: GLOBAL_ONLY }, request, 403);
  const result = await deleteEntity(serviceClient, null, payload.entityId);
  if (result.status === 200) {
    await history({ action: "setting_deleted", targetKind: "legal_entity", targetId: typeof payload.entityId === "string" ? payload.entityId : null });
  }
  return jsonResponse(result.body, request, result.status);
};
