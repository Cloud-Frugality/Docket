import { createClient } from "https://esm.sh/@supabase/supabase-js@2.111.0";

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
export async function tooMany(client: any, request: Request, action: string, perMinute: number): Promise<boolean> {
  const who = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const key = `${action}:${who}`;
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await client.from("attempts").select("key", { count: "exact", head: true }).eq("key", key).gte("at", since);
  if ((count ?? 0) >= perMinute) return true;
  await client.from("attempts").insert({ key });
  return false;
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
