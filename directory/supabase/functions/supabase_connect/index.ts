// Where Supabase's consent screen comes back to, in the browser, once someone lets Docket's OAuth app
// into a Supabase organisation. The code is traded for tokens (with the PKCE verifier only the
// directory holds), the tokens are sealed and kept, and the browser goes back to the Windows app.
//
// A client's admin connecting their own organisation has a setup. Their grant waits here, and the browser goes to
// docket://setup with a one-time value; only the app holding the setup's token turns that into the organisation
// (setup_finish), so a consent link passed to someone else builds nothing in their Supabase for whoever passed it.
// Connecting Docket's own organisation, for hosting, has no setup (README).
// Deployed with --no-verify-jwt: the browser has no token, the state and verifier are the check.
import { db, failed, json, ownUrl, randomToken, sha256 } from "../_shared/base.ts";
import { api, oauthToken, sealedTokens } from "../_shared/supabase-api.ts";

const back = (query: string) => new Response(null, { status: 302, headers: { Location: `docket://setup?${query}` } });

Deno.serve(async (request) => {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const client = db();
  try {
    // Taken once, whichever of two callbacks with the same state gets here first.
    const { data: taken } = await client.from("pending_connections").update({ approved_at: new Date().toISOString() })
      .eq("state", state).is("approved_at", null).gt("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).select("*");
    const pending = taken?.[0];
    if (!pending) return json({ error: "This link has run out. Go back to Docket and connect again." }, 400);
    if (!code) {
      await client.from("pending_connections").delete().eq("state", state);
      return back("cancelled=1");
    }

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
      await client.from("pending_connections").delete().eq("state", state);
      await client.from("connections").delete().eq("purpose", "hosting");
      const { error } = await client.from("connections").insert({ purpose: "hosting", supabase_org: supabaseOrg, ...(await sealedTokens(tokens)) });
      if (error) throw error;
      return json({ message: "Docket can now host organisations in this Supabase organisation." });
    }

    const finish = randomToken(32);
    const { error } = await client.from("pending_connections")
      .update({ supabase_org: supabaseOrg, finish_hash: await sha256(finish), ...(await sealedTokens(tokens)) }).eq("state", state);
    if (error) throw error;
    return back(`finish=${finish}`);
  } catch (err) {
    return failed(err, "connect to Supabase");
  }
});
