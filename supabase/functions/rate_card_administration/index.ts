import { internalError, jsonResponse } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { isIsoDateString, isUuid, MAX_NAME, MAX_RATE, normalizeToVocabulary, overMaxLength } from "../_shared/validation.ts";
import { requirePermission } from "../_shared/permissions.ts";
import { selectForIds } from "../_shared/paging.ts";
import { effectiveCurrency, loadOrgLocale, switchedOffError } from "../_shared/organisation-locale.ts";
import { CURRENCIES } from "../_shared/vocabularies.ts";

// Rate cards: grade rates (role/level to cost, sell) for a client or the
// standard card (client_id null), over a date range. A save creates a card or
// updates the one named by rateCardId; entries are always replaced whole, so
// the card is exactly what the client last sent.

const ALLOWED_STATUSES = ["Draft", "Active", "Inactive"] as const;

function normalizeStatus(value: unknown) {
  return normalizeToVocabulary(value, ALLOWED_STATUSES);
}

// The second half of a card's scope: which kind of work these rates price, as
// an engagement_types id the save checks. Null means any type. Absent and ""
// both mean null, so an untouched field and a cleared one end up the same.
function engagementTypeIdFrom(value: unknown): string | null | false {
  if (value === undefined || value === null || value === "") return null;
  return isUuid(value) ? value : false;
}

interface CleanEntry {
  resource_role: string;
  resource_level: string;
  cost_rate: number;
  sell_rate: number;
}

function normalizeRate(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.NaN;
}

// Validate and normalise the rows. Returns an error string rather than
// throwing so the caller can send a readable 400.
function cleanEntries(raw: unknown): { entries: CleanEntry[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: "A rate card needs at least one row." };
  }
  const entries: CleanEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null) {
      return { error: "Each rate card row must be an object." };
    }
    const row = item as Record<string, unknown>;
    const role = typeof row.resourceRole === "string" ? row.resourceRole.trim() : "";
    const level = typeof row.resourceLevel === "string" ? row.resourceLevel.trim() : "";
    if (!role || !level) {
      return { error: "Every row needs a role and level." };
    }
    if (overMaxLength(role, MAX_NAME) || overMaxLength(level, MAX_NAME)) {
      return { error: `Role and level must be ${MAX_NAME} characters or fewer.` };
    }
    // A grade can't appear twice on one card (it's a lookup matrix). Caught here
    // with a clear message rather than the unique constraint's opaque error.
    const key = `${role} ${level}`;
    if (seen.has(key)) {
      return { error: `Duplicate grade: ${role} / ${level}. Each grade may appear once.` };
    }
    seen.add(key);

    const cost = normalizeRate(row.costRate);
    const sell = normalizeRate(row.sellRate);
    if (cost > MAX_RATE || sell > MAX_RATE) {
      return { error: `Rates must be ${MAX_RATE} or less.` };
    }
    if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(sell) || sell < 0) {
      return { error: "Cost and sell must be valid non-negative numbers." };
    }

    entries.push({
      resource_role: role,
      resource_level: level,
      cost_rate: cost,
      sell_rate: sell,
    });
  }
  return { entries };
}

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {

    // One rate-limit token per mutating request.
    if (request.method !== "GET") {
      const allowed = await takeRateLimitToken(serviceClient, `ratecard:${callerId}`, 10, 1 / 6);
      if (!allowed) return jsonResponse({ error: RATE_LIMIT_RESPONSE.error }, request, RATE_LIMIT_RESPONSE.status);
    }

  // Everything here is the Rate Cards entity: the cost and sell numbers worth
  // keeping safe. GET is read; each mutation's grant is in the table below.
  if (request.method === "GET") {
    const perm = await requirePermission(serviceClient, callerId, "Rate Cards", "read");
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
  }

  // Reads
  if (request.method === "GET") {
    const url = new URL(request.url);
    const getAction = (url.searchParams.get("action") ?? "").trim().toLowerCase();

    // The cards without their rows: the shell's expiring-cards count only needs a
    // few fields per card, not every grade row.
    if (getAction === "summary") {
      const { data: cards, error: cardsError } = await serviceClient
        .from("rate_cards")
        .select("id, effective_from, effective_to, client_id, engagement_type_id, status, currency")
        .order("effective_from", { ascending: false });
      if (cardsError) return internalError(request, cardsError);
      return jsonResponse(
        {
          rateCards: (cards ?? []).map((c) => ({
            id: c.id,
            effectiveFrom: c.effective_from,
            effectiveTo: c.effective_to ?? null,
            clientId: c.client_id ?? null,
            engagementTypeId: typeof c.engagement_type_id === "string" ? c.engagement_type_id : null,
            currency: typeof c.currency === "string" ? c.currency : "ZAR",
            status: normalizeStatus(c.status) ?? "Draft",
          })),
        },
        request,
      );
    }

    // Default: every card with its entries, newest date first.
    const { data: cards, error: cardsError } = await serviceClient
      .from("rate_cards")
      .select("id, effective_from, effective_to, client_id, engagement_type_id, status, currency")
      .order("effective_from", { ascending: false });
    if (cardsError) {
      return internalError(request, cardsError);
    }

    const cardIds = (cards ?? [])
      .map((c) => (typeof c.id === "string" ? c.id : ""))
      .filter((id) => id.length > 0);

    const entriesByCard = new Map<string, unknown[]>();
    if (cardIds.length > 0) {
      // Paged, same 63-rows-per-card arithmetic as above.
      const { data: entries, error: entriesError } = await selectForIds(cardIds, (chunk) =>
        serviceClient
          .from("rate_card_entries")
          .select("id, rate_card_id, resource_role, resource_level, cost_rate, sell_rate")
          .in("rate_card_id", chunk).order("id")
      );
      if (entriesError) {
        return internalError(request, entriesError);
      }

      for (const e of entries ?? []) {
        const cardId = typeof e.rate_card_id === "string" ? e.rate_card_id : "";
        if (!cardId) continue;
        const list = entriesByCard.get(cardId) ?? [];
        const entryId = typeof e.id === "string" ? e.id : "";
        list.push({
          id: entryId,
          resourceRole: typeof e.resource_role === "string" ? e.resource_role : "",
          resourceLevel: typeof e.resource_level === "string" ? e.resource_level : "",
          costRate: typeof e.cost_rate === "number" ? e.cost_rate : Number(e.cost_rate ?? 0),
          sellRate: typeof e.sell_rate === "number" ? e.sell_rate : Number(e.sell_rate ?? 0),
        });
        // Set the array back: on the first entry for a card, get() returns a
        // fresh [] that must be stored, or every card reads as empty.
        entriesByCard.set(cardId, list);
      }
    }

    return jsonResponse({
      rateCards: (cards ?? []).map((card) => ({
        id: typeof card.id === "string" ? card.id : "",
        effectiveFrom: typeof card.effective_from === "string" ? card.effective_from : "",
        effectiveTo: typeof card.effective_to === "string" ? card.effective_to : null,
        clientId: typeof card.client_id === "string" ? card.client_id : null,
        engagementTypeId: typeof card.engagement_type_id === "string" ? card.engagement_type_id : null,
        currency: typeof card.currency === "string" ? card.currency : "ZAR",
        status: normalizeStatus(card.status) ?? "Draft",
        entries: entriesByCard.get(typeof card.id === "string" ? card.id : "") ?? [],
      })),
    }, request);
  }

  // Mutations are accepted on any of these verbs; anything else is refused.
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
    return jsonResponse({ error: "Method not allowed." }, request, 405);
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";

  // One table binds each mutation to its permission.
  const mutations: Record<string, { permission: "write" | "delete"; run: () => Promise<Response> }> = {
    save: { permission: "write", run: () => handleSave() },
    delete: { permission: "delete", run: () => handleDelete() },
  };
  const mutation = Object.hasOwn(mutations, action) ? mutations[action] : undefined;
  if (!mutation) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
  {
    const perm = await requirePermission(serviceClient, callerId, "Rate Cards", mutation.permission);
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
  }

  // Save: create a card, or update the one identified by rateCardId
  async function handleSave(): Promise<Response> {
    const rateCardId = typeof payload.rateCardId === "string" ? payload.rateCardId.trim() : "";
    if (rateCardId && !isUuid(rateCardId)) {
      return jsonResponse({ error: "Invalid rateCardId." }, request, 400);
    }
    const effectiveFrom = typeof payload.effectiveFrom === "string" ? payload.effectiveFrom.trim() : "";
    if (!isIsoDateString(effectiveFrom)) {
      return jsonResponse({ error: "effectiveFrom must be a date (yyyy-mm-dd)." }, request, 400);
    }
    // The end date is mandatory: every card runs over a closed range.
    const effectiveTo = typeof payload.effectiveTo === "string" ? payload.effectiveTo.trim() : "";
    if (!isIsoDateString(effectiveTo)) {
      return jsonResponse({ error: "effectiveTo must be a date (yyyy-mm-dd)." }, request, 400);
    }
    if (effectiveTo < effectiveFrom) {
      return jsonResponse({ error: "effectiveTo cannot be before effectiveFrom." }, request, 400);
    }
    // Optional client scope. Empty or absent means the standard card (client_id null).
    const clientIdRaw = typeof payload.clientId === "string" ? payload.clientId.trim() : "";
    if (clientIdRaw && !isUuid(clientIdRaw)) {
      return jsonResponse({ error: "Invalid clientId." }, request, 400);
    }
    const clientId: string | null = clientIdRaw || null;

    // Optional engagement-type scope. Absent or empty means any type.
    // The card's currency: the organisation's when locked or not sent.
    const askedCurrency = typeof payload.currency === "string" ? payload.currency.trim().toUpperCase() : "";
    if (askedCurrency && !(CURRENCIES as readonly string[]).includes(askedCurrency)) {
      return jsonResponse({ error: `currency must be one of: ${CURRENCIES.join(", ")}.` }, request, 400);
    }
    const locale = await loadOrgLocale(serviceClient);
    const currency = effectiveCurrency(askedCurrency, locale);
    const engagementTypeId = engagementTypeIdFrom(payload.engagementTypeId);
    if (engagementTypeId === false) {
      return jsonResponse({ error: "Invalid engagementTypeId." }, request, 400);
    }
    const off = switchedOffError(locale, { client: !!clientId, engagement: !!engagementTypeId });
    if (off) return jsonResponse({ error: off }, request, 400);
    let engagementTypeName: string | null = null;
    if (engagementTypeId) {
      const { data: type, error: typeError } = await serviceClient
        .from("engagement_types").select("name").eq("id", engagementTypeId).maybeSingle();
      if (typeError) return internalError(request, typeError);
      if (!type) return jsonResponse({ error: "That engagement type does not exist." }, request, 400);
      engagementTypeName = String(type.name);
    }

    // Status: Draft when absent (a new card is a draft); otherwise one of the
    // allowed values.
    const status = payload.status === undefined ? "Draft" : normalizeStatus(payload.status);
    if (status === null) {
      return jsonResponse({ error: `status must be one of: ${ALLOWED_STATUSES.join(", ")}.` }, request, 400);
    }

    const cleaned = cleanEntries(payload.entries);
    if ("error" in cleaned) {
      return jsonResponse({ error: cleaned.error }, request, 400);
    }

    // A card is identified by its id, since one scope has many cards over time.
    // rateCardId present updates that card; absent inserts a new one.
    if (rateCardId) {
      // Mirrors the delete guard below: the last standard card is the fallback for
      // every client without their own, so it can't be set Inactive either. Only
      // checked when this save would deactivate a currently active standard card.
      if (status === "Inactive") {
        const { data: before } = await serviceClient
          .from("rate_cards")
          .select("client_id, status")
          .eq("id", rateCardId)
          .maybeSingle();

        if (before && before.client_id === null && before.status !== "Inactive" && clientId === null) {
          const { count, error: countError } = await serviceClient
            .from("rate_cards")
            .select("id", { count: "exact", head: true })
            .is("client_id", null);
          if (countError) {
            return internalError(request, countError);
          }
          if ((count ?? 0) <= 1) {
            return jsonResponse({ error: "The last Standard Rate Card cannot be disabled." }, request, 400);
          }
        }
      }
    }

    // The card upsert and entry replace run in one transaction in save_rate_card,
    // so a failure can't leave a card with no grades.
    const { data: saveResult, error: saveError } = await serviceClient.rpc("save_rate_card", {
      p_rate_card_id: rateCardId || null,
      p_effective_from: effectiveFrom,
      p_effective_to: effectiveTo,
      p_client_id: clientId,
      p_engagement_type_id: engagementTypeId,
      p_currency: currency,
      p_status: status,
      p_entries: cleaned.entries,
      p_actor: callerId,
    });
    if (saveError) {
      // Two active standard cards may never cover the same day
      // (rate_cards_standard_active_no_overlap), because the standard card is the
      // fallback pricing. Client cards may overlap. Turn the DB rejection into a
      // clear 400.
      const saveErrorMessage = typeof saveError.message === "string" ? saveError.message : "";
      if (saveError.code === "23P01" || saveErrorMessage.includes("rate_cards_standard_overlap_excl")) {
        // The clash is on the pair (standard scope + engagement type), so the message
        // says which type: a Managed Services standard card can sit beside a
        // Professional Services one on the same dates.
        const scopeSaid = engagementTypeName === null ? "for any engagement type" : `for ${engagementTypeName}`;
        return jsonResponse(
          { error: `A Standard Rate Card ${scopeSaid} cannot overlap another Active one with the same engagement type. Adjust the dates, change the engagement type, or deactivate the other card first.` },
          request,
          400,
        );
      }
      return internalError(request, saveError);
    }

    const rpcResult = (saveResult ?? {}) as Record<string, unknown>;
    const cardId = typeof rpcResult.rateCardId === "string" ? rpcResult.rateCardId : rateCardId;
    const created = rpcResult.created === true;

    return jsonResponse({ message: created ? "Rate card created." : "Rate card updated.", rateCardId: cardId }, request);
  }

  // Delete a card (its entries cascade)
  async function handleDelete(): Promise<Response> {
    const rateCardId = typeof payload.rateCardId === "string" ? payload.rateCardId.trim() : "";
    if (!isUuid(rateCardId)) {
      return jsonResponse({ error: "Invalid rateCardId." }, request, 400);
    }

    const { data: existing } = await serviceClient
      .from("rate_cards")
      .select("client_id")
      .eq("id", rateCardId)
      .maybeSingle();

    // The standard card (client_id null) is the fallback for every client without
    // their own, so the last one must survive.
    if (existing && existing.client_id === null) {
      const { count, error: countError } = await serviceClient
        .from("rate_cards")
        .select("id", { count: "exact", head: true })
        .is("client_id", null);
      if (countError) {
        return internalError(request, countError);
      }
      if ((count ?? 0) <= 1) {
        return jsonResponse({ error: "The last Standard Rate Card cannot be deleted." }, request, 400);
      }
    }

    const { error } = await serviceClient.from("rate_cards").delete().eq("id", rateCardId);
    if (error) {
      return internalError(request, error);
    }

    return jsonResponse({ message: "Rate card deleted." }, request);
  }

  return mutation.run();
  }));
