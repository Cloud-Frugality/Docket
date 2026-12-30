import { createClient } from "https://esm.sh/@supabase/supabase-js@2.111.0";
import { callerAddress } from "./rules.ts";

// The directory's own project: its address, and the keys every function is given.
export const ownUrl = () => Deno.env.get("SUPABASE_URL") ?? "";
export const ownPublishableKey = () => Deno.env.get("SUPABASE_ANON_KEY") ?? "";

// deno-lint-ignore no-explicit-any
export function db(): any {
  return createClient(ownUrl(), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A failure nobody can do anything about: logged here, said plainly there. */
export function failed(err: unknown, what: string): Response {
  console.error(what, err);
  return json({ error: `Docket couldn't ${what} just now. Try again in a minute.` }, 500);
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A random value that can go in a URL. */
export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The database's scheduler and nobody else, by the shared secret, compared in constant time. */
export function cronAuthorized(sent: string | null): boolean {
  const want = Deno.env.get("CRON_SECRET") ?? "";
  if (!sent || !want || sent.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= sent.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

/** Counts a public call and says whether it is one too many: so many a minute for each address and action. */
// deno-lint-ignore no-explicit-any
export function tooMany(client: any, request: Request, action: string, perMinute: number, failClosed = false): Promise<boolean> {
  return overLimit(client, `${action}:${callerAddress(request.headers)}`, perMinute, 60, failClosed);
}

/** Counts one call under a key and says whether it is one too many in the last so many seconds. Counted and noted in one step. */
// deno-lint-ignore no-explicit-any
export async function overLimit(client: any, key: string, limit: number, seconds: number, failClosed = false): Promise<boolean> {
  const { data, error } = await client.rpc("take_attempt", { p_key: key, p_limit: limit, p_seconds: seconds });
  // Fails open unless told otherwise, as the servers' own limits do. A lookup fails closed: while nothing can be
  // counted, its answers would be a free list of who works where.
  if (error) {
    console.error("take_attempt failed:", error.message ?? error);
    return failClosed;
  }
  return data !== true;
}

/** Whether a key is already at its limit, without counting this call: for limits counted only on some answers. */
// deno-lint-ignore no-explicit-any
export async function atLimit(client: any, key: string, limit: number, seconds: number, failClosed = false): Promise<boolean> {
  const { data, error } = await client.rpc("attempts_over", { p_key: key, p_limit: limit, p_seconds: seconds });
  if (error) {
    console.error("attempts_over failed:", error.message ?? error);
    return failClosed;
  }
  return data === true;
}

/** Takes back the newest count under a key: a place taken before the answer was known, that turned out not to count. */
// deno-lint-ignore no-explicit-any
export async function giveBack(client: any, key: string): Promise<void> {
  const { error } = await client.rpc("give_back_attempt", { p_key: key });
  // Left counted: errs towards asking for a code, never towards answering.
  if (error) console.error("give_back_attempt failed:", error.message ?? error);
}

/**
 * Signs a licence with Docket's licence key (LICENCE_KEY: an ECDSA P-256 private key, PKCS8 in base64, which
 * scripts/directory-admin.mjs licence-key makes and sets). The signature is r and s side by side, in base64.
 */
export async function signLicence(payload: string): Promise<string> {
  const der = Uint8Array.from(atob(Deno.env.get("LICENCE_KEY") ?? ""), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(payload)));
  return btoa(String.fromCharCode(...signature));
}
