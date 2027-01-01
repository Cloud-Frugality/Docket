// Supabase's Management API, as Docket's OAuth app: in Docket's own organisation for hosted clients,
// or in a client's for one that brings their own. The tokens are refreshed here as they run out.
import { open, seal } from "./seal.ts";
import { lostTryDue, refreshRefused } from "./rules.ts";

const API = "https://api.supabase.com";

// No call to Supabase waits for ever: a project that holds one open would otherwise hold up every organisation's turn.
const WAIT_MS = 60_000;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function basicAuth(): string {
  return "Basic " + btoa(`${Deno.env.get("OAUTH_CLIENT_ID") ?? ""}:${Deno.env.get("OAUTH_CLIENT_SECRET") ?? ""}`);
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/** Trades a code from the consent screen, or a refresh token, for fresh tokens. */
export async function oauthToken(form: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${API}/v1/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", Authorization: basicAuth() },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.access_token !== "string") throw new ApiError(res.status, `OAuth token: ${JSON.stringify(body)}`);
  return body as Tokens;
}

export const sealedTokens = async (t: Tokens) => ({
  access_token: await seal(t.access_token),
  refresh_token: await seal(t.refresh_token),
  expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
});

/** Docket's access to a Supabase organisation was taken away; nothing there can be done until it is given back. */
export class ConnectionLost extends Error {
  constructor(hosting: boolean) {
    super(hosting
      ? "Docket's access to its own Supabase organisation was taken away. Connect it again: directory-admin.mjs connect-hosting."
      : "Docket's access to their Supabase organisation was taken away. Send them a reconnect link from Docket Admin.");
  }
}

/** A working access token for a connection, refreshed first when it has under five minutes left. */
// deno-lint-ignore no-explicit-any
export async function accessToken(client: any, connectionId: string): Promise<string> {
  const { data: c, error } = await client.from("connections").select("*").eq("id", connectionId).single();
  if (error || !c) throw new Error(`No connection ${connectionId}.`);
  const hosting = c.purpose === "hosting";
  // Lost: Supabase isn't asked again until an hour has passed.
  if (c.lost_at && !lostTryDue(c.lost_tried_at, new Date())) throw new ConnectionLost(hosting);
  if (!c.lost_at && new Date(c.expires_at).getTime() - Date.now() > 5 * 60_000) return open(c.access_token);
  let fresh;
  try {
    fresh = await oauthToken({ grant_type: "refresh_token", refresh_token: await open(c.refresh_token) });
  } catch (err) {
    if (err instanceof ApiError && refreshRefused(err.status)) {
      const now = new Date().toISOString();
      await client.from("connections").update({ lost_at: c.lost_at ?? now, lost_tried_at: now }).eq("id", connectionId);
      throw new ConnectionLost(hosting);
    }
    throw err;
  }
  const { error: saveError } = await client.from("connections").update({ ...(await sealedTokens(fresh)), lost_at: null, lost_tried_at: null })
    .eq("id", connectionId);
  if (saveError) throw saveError;
  return fresh.access_token;
}

export async function api<T = unknown>(token: string, method: string, path: string, body?: unknown, waitMs = WAIT_MS): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(waitMs),
  });
  const text = await res.text();
  if (!res.ok) throw new ApiError(res.status, `${method} ${path}: HTTP ${res.status} ${text.slice(0, 500)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Runs SQL on a project's database as its owner. */
export const runSql = <T = unknown>(token: string, ref: string, query: string, waitMs = WAIT_MS) =>
  api<T>(token, "POST", `/v1/projects/${ref}/database/query`, { query }, waitMs);

/** Deploys one function from its files, laid out as deploy-fn.mjs lays them out. */
export async function deployFunction(token: string, ref: string, slug: string, files: { rel: string; text: string }[], verifyJwt: boolean) {
  const form = new FormData();
  form.append("metadata", JSON.stringify({ name: slug, entrypoint_path: "source/index.ts", verify_jwt: verifyJwt }));
  for (const f of files) form.append("file", new Blob([f.text], { type: "application/typescript" }), f.rel);
  const res = await fetch(`${API}/v1/projects/${ref}/functions/deploy?slug=${slug}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(2 * WAIT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new ApiError(res.status, `deploy ${slug}: HTTP ${res.status} ${text.slice(0, 500)}`);
}
