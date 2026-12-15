import { internalError, jsonResponse, readPayload } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { getEnvVars } from "../_shared/env.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { isUuid } from "../_shared/validation.ts";
import { audited } from "../_shared/audit-guard.ts";
import { assistantSettings } from "../_shared/assistant-store.ts";
import {
  ASSISTANTS_OFF, firstRedirectUri, isAuthorizationId, isWebAddress, mcpAddresses, NOT_A_WEB_PAGE, redirectHost, REQUEST_GONE,
  type AssistantAbility, type AssistantSetting,
} from "../_shared/assistants.ts";
import type { ServiceClient } from "../_shared/service-client.ts";

// Docket for assistants: the person's own connections. Supabase Auth's OAuth server sends a sign-in request to
// the oauth_consent function, which hands it to the Windows app; the app reads it here and the person approves
// or denies it here. Approving writes the ledger row (assistant_approvals) that mcp needs before it takes the
// app's tokens, and this function, unlike Auth, needs MFA. Everyone manages their own connections only; the
// organisation's setting decides whether any may be made.

type Row = Record<string, unknown>;

interface Ctx {
  request: Request;
  serviceClient: ServiceClient;
  callerId: string;
  /** The organisation's switch, and what assistants may do when it is on. */
  assistants: AssistantSetting;
  abilities: AssistantAbility[];
  params: URLSearchParams;
  payload: Row;
}

const env = getEnvVars();

/** Calls Supabase Auth as the caller, with their own token, so Auth checks the request is theirs too. */
async function auth(ctx: Ctx, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; body: Row }> {
  if ("error" in env) throw new Error(env.error);
  const response = await fetch(`${env.supabaseUrl}/auth/v1${path}`, {
    method,
    headers: {
      Authorization: ctx.request.headers.get("authorization") ?? "",
      apikey: env.publishableKey,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const read = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body: read && typeof read === "object" ? read as Row : {} };
}

interface SignInRequest {
  authorizationId: string;
  clientId: string;
  name: string;
  redirectUri: string;
  /** Approved before: Auth only gave where to send the browser. */
  alreadyConnected: boolean;
  redirectUrl: string | null;
}

/**
 * One sign-in request, as Auth gives it to the caller and as it stands in Auth's tables: it must be theirs and
 * not run out, and its return address must be a web page. The request, or the response that refuses it.
 */
async function signInRequest(ctx: Ctx, authorizationId: unknown): Promise<SignInRequest | Response> {
  const { request, serviceClient, callerId } = ctx;
  const gone = () => jsonResponse({ error: REQUEST_GONE }, request, 404);
  if (!isAuthorizationId(authorizationId)) return gone();
  const given = await auth(ctx, "GET", `/oauth/authorizations/${encodeURIComponent(authorizationId)}`);
  if (!given.ok) return gone();
  const { data, error } = await serviceClient.rpc("assistant_authorization", { p_authorization_id: authorizationId });
  if (error) return internalError(request, error, "read authorization");
  const kept = (data ?? null) as Row | null;
  if (!kept || kept.userId !== callerId || kept.expired === true) return gone();
  const alreadyConnected = typeof given.body.redirect_url === "string" && !given.body.authorization_id;
  if (!alreadyConnected && kept.status !== "pending") return gone();
  const client = (given.body.client ?? {}) as Row;
  const found: SignInRequest = {
    authorizationId,
    clientId: String(client.id ?? kept.clientId ?? ""),
    name: String(client.name ?? kept.clientName ?? ""),
    redirectUri: String(given.body.redirect_uri ?? kept.redirectUri ?? ""),
    alreadyConnected,
    redirectUrl: alreadyConnected ? String(given.body.redirect_url) : null,
  };
  if (!isUuid(found.clientId)) return gone();
  if (!isWebAddress(found.redirectUri)) return jsonResponse({ error: NOT_A_WEB_PAGE }, request, 400);
  return found;
}

/** GET ?action=list: the apps the caller has connected, the organisation's setting and the address of Docket's MCP server. */
async function readList(ctx: Ctx): Promise<Response> {
  const { request, serviceClient, callerId, assistants, abilities } = ctx;
  const { data, error } = await serviceClient.rpc("assistant_connections", { p_user: callerId });
  if (error) return internalError(request, error, "connections");
  const apps = ((data ?? []) as Row[]).map((app) => ({
    clientId: String(app.clientId),
    name: String(app.name ?? ""),
    redirectHost: redirectHost(firstRedirectUri(app.redirectUris)),
    connectedAt: app.connectedAt ?? null,
    // When the app last fetched a fresh token or first signed in, whichever is later.
    lastUsedAt: app.lastUsedAt ?? null,
  }));
  return jsonResponse({ assistants, abilities, mcpUrl: "error" in env ? "" : mcpAddresses(env.supabaseUrl).resource, apps }, request);
}

/** GET ?action=authorization&authorizationId=: one sign-in request, for the person to approve or deny. */
async function readAuthorization(ctx: Ctx): Promise<Response> {
  const { request, assistants, abilities, params } = ctx;
  if (assistants === "off") return jsonResponse({ error: ASSISTANTS_OFF }, request, 403);
  const found = await signInRequest(ctx, params.get("authorizationId"));
  if (found instanceof Response) return found;
  return jsonResponse({
    clientId: found.clientId,
    name: found.name,
    redirectHost: redirectHost(found.redirectUri),
    redirectUri: found.redirectUri,
    assistants,
    abilities,
    alreadyConnected: found.alreadyConnected,
  }, request);
}

const COULD_NOT_FINISH = "The app could not be connected. Start connecting again from the app.";

/**
 * POST { authorizationId }: the person approves the app. Auth is told, and the approval goes in the ledger,
 * so the session the app signs in to next is taken by mcp. Answers where to send the browser.
 */
async function approve(ctx: Ctx): Promise<Response> {
  const { request, serviceClient, callerId, assistants, payload } = ctx;
  if (assistants === "off") return jsonResponse({ error: ASSISTANTS_OFF }, request, 403);
  const found = await signInRequest(ctx, payload.authorizationId);
  if (found instanceof Response) return found;
  let redirectUrl = found.redirectUrl;
  const failed = await audited(serviceClient, request, {
    actor: callerId,
    action: "assistant_connected",
    kind: "assistant",
    targetId: found.clientId,
    targetName: found.name,
    detail: `Returns to ${redirectHost(found.redirectUri)}.`,
  }, async () => {
    if (!found.alreadyConnected) {
      const given = await auth(ctx, "POST", `/oauth/authorizations/${encodeURIComponent(found.authorizationId)}/consent`, { action: "approve" });
      if (!given.ok || typeof given.body.redirect_url !== "string") return jsonResponse({ error: COULD_NOT_FINISH }, request, 409);
      redirectUrl = given.body.redirect_url;
    }
    if (!isWebAddress(redirectUrl)) return jsonResponse({ error: NOT_A_WEB_PAGE }, request, 400);
    // Once for each request: approving the same one again changes nothing.
    const { error } = await serviceClient.from("assistant_approvals").upsert(
      { user_id: callerId, client_id: found.clientId, authorization_id: found.authorizationId },
      { onConflict: "authorization_id", ignoreDuplicates: true },
    );
    return error ? internalError(request, error, "approval ledger") : null;
  });
  return failed ?? jsonResponse({ redirectUrl }, request);
}

/** POST { authorizationId }: the person turns the app away. Answers where to send the browser. */
async function deny(ctx: Ctx): Promise<Response> {
  const { request, payload } = ctx;
  const found = await signInRequest(ctx, payload.authorizationId);
  if (found instanceof Response) return found;
  const given = await auth(ctx, "POST", `/oauth/authorizations/${encodeURIComponent(found.authorizationId)}/consent`, { action: "deny" });
  if (!given.ok || !isWebAddress(given.body.redirect_url)) return jsonResponse({ error: REQUEST_GONE }, request, 404);
  return jsonResponse({ redirectUrl: given.body.redirect_url }, request);
}

/** POST { clientId }: takes an app off. Auth ends its sessions; the ledger's approvals for it end too. */
async function disconnect(ctx: Ctx): Promise<Response> {
  const { request, serviceClient, callerId, payload } = ctx;
  if (!isUuid(payload.clientId)) return jsonResponse({ error: "Invalid clientId." }, request, 400);
  const clientId = payload.clientId.trim().toLowerCase();
  const { data, error } = await serviceClient.rpc("assistant_connections", { p_user: callerId });
  if (error) return internalError(request, error, "connections");
  const app = ((data ?? []) as Row[]).find((a) => a.clientId === clientId);
  if (!app) return jsonResponse({ error: "That app isn't connected." }, request, 404);
  const failed = await audited(serviceClient, request, {
    actor: callerId,
    action: "assistant_disconnected",
    kind: "assistant",
    targetId: clientId,
    targetName: String(app.name ?? ""),
  }, async () => {
    const given = await auth(ctx, "DELETE", `/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`);
    if (!given.ok) return jsonResponse({ error: "The app could not be disconnected. Try again." }, request, 502);
    const { error: ledgerError } = await serviceClient.from("assistant_approvals").update({ revoked_at: new Date().toISOString() })
      .eq("user_id", callerId).eq("client_id", clientId).is("revoked_at", null);
    return ledgerError ? internalError(request, ledgerError, "approval ledger") : null;
  });
  return failed ?? jsonResponse({ ok: true }, request);
}

const READS: Record<string, (ctx: Ctx) => Promise<Response>> = {
  list: readList,
  authorization: readAuthorization,
};

// One table binds each change to its handler; each is the caller's own connections only.
const MUTATIONS: Record<string, (ctx: Ctx) => Promise<Response>> = {
  approve,
  deny,
  disconnect,
};

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
    let setting: { assistants: AssistantSetting; abilities: AssistantAbility[] };
    try {
      const { assistants, abilities } = await assistantSettings(serviceClient);
      setting = { assistants, abilities };
    } catch (error) {
      return internalError(request, error, "organisation");
    }

    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const action = params.get("action") ?? "";
      if (!Object.hasOwn(READS, action)) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
      return READS[action]({ request, serviceClient, callerId, ...setting, params, payload: {} });
    }

    // Changes come one at a time; this stops a script, not a person.
    const allowed = await takeRateLimitToken(serviceClient, `connections:${callerId}`, 10, 0.2);
    if (!allowed) return jsonResponse({ error: RATE_LIMIT_RESPONSE.error }, request, RATE_LIMIT_RESPONSE.status);
    const payload = await readPayload(request);
    const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";
    const run = Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
    if (!run) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
    return run({ request, serviceClient, callerId, ...setting, params: new URLSearchParams(), payload });
  }));
