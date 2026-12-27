// What the directory function and the consent callback both do while an organisation is set up.
import { ownUrl, sha256 } from "./base.ts";

/** Supabase's consent screen, with PKCE: only whoever holds the verifier can trade the code it gives. */
export async function consentAddress(clientId: string, state: string, verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: `${ownUrl()}/functions/v1/supabase_connect`, response_type: "code",
    state, code_challenge: challenge, code_challenge_method: "S256",
  });
  return `https://api.supabase.com/v1/oauth/authorize?${q}`;
}

/** An address as the directory keeps it: hashed, so it holds no list of who works where. */
export const addressHash = (email: string) => sha256(email.trim().toLowerCase());

/** The first administrator's address leads to the new organisation, as an invited person's does. */
// deno-lint-ignore no-explicit-any
export async function rememberAdmin(client: any, organisationId: string, email: string) {
  const { error } = await client.from("addresses")
    .upsert({ address_hash: await addressHash(email), organisation_id: organisationId }, { ignoreDuplicates: true });
  if (error) throw error;
}
