// What the directory function and the consent callback both do while an organisation is set up.
import { ownUrl, randomToken } from "./base.ts";
import { domainOf, isPublicDomain } from "./rules.ts";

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

/** The admin's own email domain is the first to prove, so it is waiting for them. */
// deno-lint-ignore no-explicit-any
export async function claimEmailDomain(client: any, organisationId: string, email: string) {
  const domain = domainOf(email);
  if (domain && !isPublicDomain(domain)) {
    await client.from("domains").upsert({ domain, organisation_id: organisationId, token: randomToken(18) }, { ignoreDuplicates: true });
  }
}
