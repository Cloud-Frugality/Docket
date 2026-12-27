// Where Supabase's consent screen comes back to, in the browser, once someone lets Docket's OAuth app
// into a Supabase organisation. The code is traded for tokens (with the PKCE verifier only the
// directory holds), the tokens are sealed and kept, and the browser goes back to the Windows app.
//
// A client's admin connecting their own organisation has a setup: their organisation is made, to be
// built in their Supabase. Connecting Docket's own organisation, for hosting, has none (README).
// Deployed with --no-verify-jwt: the browser has no token, the state and verifier are the check.
import { db, failed, json, ownUrl } from "../_shared/base.ts";
import { api, oauthToken, sealedTokens } from "../_shared/supabase-api.ts";
import { claimEmailDomain } from "../_shared/setup.ts";

const back = (query: string) => new Response(null, { status: 302, headers: { Location: `docket://setup?${query}` } });

Deno.serve(async (request) => {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const client = db();
  try {
    const { data: pending } = await client.from("pending_connections").select("*").eq("state", state).maybeSingle();
    if (!pending || Date.now() - new Date(pending.created_at).getTime() > 30 * 60_000) {
      return json({ error: "This link has run out. Go back to Docket and connect again." }, 400);
    }
    await client.from("pending_connections").delete().eq("state", state);
    if (!code) return back("cancelled=1");

    const tokens = await oauthToken({
      grant_type: "authorization_code", code, code_verifier: pending.verifier,
      redirect_uri: `${ownUrl()}/functions/v1/supabase_connect`,
    });
    // The grant is for one organisation, the one picked on the consent screen.
    const orgs = await api<{ slug?: string; id: string }[]>(tokens.access_token, "GET", "/v1/organizations");
    if (!orgs.length) return back("error=" + encodeURIComponent("Docket wasn't given an organisation in Supabase."));
    const supabaseOrg = orgs[0].slug ?? orgs[0].id;

    if (!pending.setup_id) {
      // Docket's own organisation: it replaces any earlier connection for hosting.
      await client.from("connections").delete().eq("purpose", "hosting");
      const { error } = await client.from("connections").insert({ purpose: "hosting", supabase_org: supabaseOrg, ...(await sealedTokens(tokens)) });
      if (error) throw error;
      return json({ message: "Docket can now host organisations in this Supabase organisation." });
    }

    const { data: setup } = await client.from("setups").select("*").eq("id", pending.setup_id).single();
    if (setup.organisation_id) return back("connected=1");
    const { data: connection, error: connError } = await client.from("connections")
      .insert({ purpose: "client", supabase_org: supabaseOrg, ...(await sealedTokens(tokens)) }).select("id").single();
    if (connError) throw connError;
    const { data: org, error } = await client.from("organisations").insert({
      name: setup.organisation_name, hosting: "own", connection_id: connection.id, region: setup.region,
      admin_email: setup.email, admin_first_name: setup.first_name, admin_last_name: setup.last_name,
    }).select("id").single();
    if (error) throw error;
    await client.from("setups").update({ organisation_id: org.id }).eq("id", setup.id);
    await claimEmailDomain(client, org.id, setup.email);
    return back("connected=1");
  } catch (err) {
    return failed(err, "connect to Supabase");
  }
});
