// Where Supabase's consent screen comes back to, in the browser, once someone lets Docket's OAuth app
// into a Supabase organisation. The code is traded for tokens (with the PKCE verifier only the
// directory holds), the tokens are sealed and kept, and the browser goes back to the Windows app.
//
// A client's admin connecting their own organisation has a setup. Their grant waits here, and the browser goes to
// docket://setup with a one-time value; only the app holding the setup's token turns that into the organisation
// (setup_finish), so a consent link passed to someone else builds nothing in their Supabase for whoever passed it.
// Connecting Docket's own organisation, for hosting, has no setup (README).
//
// A reconnect link from Docket Admin (?reconnect=) gives back the access of an organisation on its own Supabase
// that was taken away: it opens the consent screen, and the grant replaces the old one only if it reaches that
// organisation's project.
// Deployed with --no-verify-jwt: the browser has no token, the state and verifier are the check.
import { db, failed, json, ownUrl, randomToken, sha256 } from "../_shared/base.ts";
import { consentAddress } from "../_shared/setup.ts";
import { api, ApiError, oauthToken, sealedTokens } from "../_shared/supabase-api.ts";

const back = (query: string) => new Response(null, { status: 302, headers: { Location: `docket://setup?${query}` } });

// A plain page for whoever opened a reconnect link: no script, nothing loaded, nothing of theirs in it.
const page = (title: string, line: string, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px Segoe UI,sans-serif;margin:15vh auto;max-width:520px;padding:0 24px">` +
    `<h1 style="font-size:22px">${title}</h1><p>${line}</p>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Cache-Control": "no-store" },
  });

/** A reconnect link: the consent screen, for the organisation the link was made for, while it works. */
// deno-lint-ignore no-explicit-any
async function startReconnect(client: any, token: string): Promise<Response> {
  const clientId = Deno.env.get("OAUTH_CLIENT_ID");
  if (!clientId || token.length < 20) return page("This Link Doesn't Work", "Ask Docket for a new one.", 400);
  const { data: org } = await client.from("organisations").select("id, hosting, reconnect_expires_at")
    .eq("reconnect_hash", await sha256(token)).maybeSingle();
  if (!org || org.hosting !== "own" || !org.reconnect_expires_at || new Date(org.reconnect_expires_at) < new Date()) {
    return page("This Link Has Run Out", "Ask Docket for a new one.", 400);
  }
  const state = randomToken(24), verifier = randomToken(48);
  const { error } = await client.from("pending_connections").insert({ state, verifier, organisation_id: org.id });
  if (error) throw error;
  return new Response(null, { status: 302, headers: { Location: await consentAddress(clientId, state, verifier) } });
}

Deno.serve(async (request) => {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const client = db();
  try {
    const reconnect = url.searchParams.get("reconnect");
    if (reconnect !== null) return await startReconnect(client, reconnect);
    // Taken once, whichever of two callbacks with the same state gets here first.
    const { data: taken } = await client.from("pending_connections").update({ approved_at: new Date().toISOString() })
      .eq("state", state).is("approved_at", null).gt("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).select("*");
    const pending = taken?.[0];
    if (!pending) return json({ error: "This link has run out. Go back to Docket and connect again." }, 400);
    if (!code) {
      await client.from("pending_connections").delete().eq("state", state);
      return pending.organisation_id ? page("Not Connected", "Docket still can't reach your server. Open the link again when you're ready.") : back("cancelled=1");
    }

    const tokens = await oauthToken({
      grant_type: "authorization_code", code, code_verifier: pending.verifier,
      redirect_uri: `${ownUrl()}/functions/v1/supabase_connect`,
    });
    // The grant is for one organisation, the one picked on the consent screen.
    const orgs = await api<{ slug?: string; id: string }[]>(tokens.access_token, "GET", "/v1/organizations");
    if (!orgs.length) return back("error=" + encodeURIComponent("Docket wasn't given an organisation in Supabase."));
    const supabaseOrg = orgs[0].slug ?? orgs[0].id;

    if (pending.organisation_id) {
      await client.from("pending_connections").delete().eq("state", state);
      const { data: org } = await client.from("organisations").select("id, project_ref, connection_id, reconnect_expires_at")
        .eq("id", pending.organisation_id).maybeSingle();
      if (!org?.connection_id || !org.project_ref || !org.reconnect_expires_at || new Date(org.reconnect_expires_at) < new Date()) {
        return page("This Link Has Run Out", "Ask Docket for a new one.", 400);
      }
      // The grant must reach this organisation's own project, so a link opened by someone else gives nothing away.
      try {
        await api(tokens.access_token, "GET", `/v1/projects/${org.project_ref}`);
      } catch (err) {
        if (err instanceof ApiError && err.status < 500) {
          return page("That Isn't Docket's Organisation", "Pick the Supabase organisation that holds your Docket server, and open the link again.", 400);
        }
        throw err;
      }
      const { error } = await client.from("connections")
        .update({ supabase_org: supabaseOrg, ...(await sealedTokens(tokens)), lost_at: null, lost_tried_at: null }).eq("id", org.connection_id);
      if (error) throw error;
      // The link is spent, and a stalled upgrade is tried again at once.
      await client.from("organisations").update({ reconnect_hash: null, reconnect_expires_at: null, attempts: 0 }).eq("id", org.id);
      return page("Docket Is Connected Again", "Docket can reach your server again. You can close this page.");
    }

    if (!pending.setup_id) {
      // Docket's own organisation. The connection is kept and its tokens replaced, as hosted organisations point at
      // it; a different Supabase organisation would leave their projects out of reach, so it is refused while any do.
      await client.from("pending_connections").delete().eq("state", state);
      const { data: was } = await client.from("connections").select("id, supabase_org").eq("purpose", "hosting").maybeSingle();
      if (was && was.supabase_org !== supabaseOrg) {
        const { count } = await client.from("organisations").select("id", { count: "exact", head: true }).eq("connection_id", was.id);
        if (count) return json({ error: "That isn't the Supabase organisation Docket hosts in. Connect that one again." }, 409);
      }
      const { error } = was
        ? await client.from("connections").update({ supabase_org: supabaseOrg, ...(await sealedTokens(tokens)), lost_at: null, lost_tried_at: null }).eq("id", was.id)
        : await client.from("connections").insert({ purpose: "hosting", supabase_org: supabaseOrg, ...(await sealedTokens(tokens)) });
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
