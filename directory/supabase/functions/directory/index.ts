// The directory, as the Windows app asks it. Every call is a POST naming an action.
//
// Before anyone signs in:
//   lookup   {email}                 the server for a work email's domain, once that domain is proved
//   join     {organisation}          the server for an invitation's organisation
//   licence  {organisation}          whether it is switched on, signed, so the app can't be told otherwise
// Setting up a new organisation, with a setup code Docket gave them:
//   setup_start   {code, email, firstName, lastName, organisation}   emails a 6-digit code
//   setup_resend  {setupId}
//   setup_confirm {setupId, code}    gives the token for the rest
//   setup_hosting {token, hosting: "docket" | "own", region}         "own" gives Supabase's consent address
//   setup_status  {token}            how the new server is coming on, and its address once ready
//   setup_domain_add, setup_domain_check, setup_domain_remove {token, domain}
// A signed-in global admin of a ready organisation, with their own server's token as the bearer:
//   domains, domain_add, domain_check, domain_remove {organisation, domain?}
import { db, failed, json, ownPublishableKey, ownUrl, randomToken, sha256, signLicence, tooMany } from "../_shared/base.ts";
import { claimEmailDomain, consentAddress } from "../_shared/setup.ts";
import {
  cleanDomain, cleanEmail, cleanName, domainOf, isGlobalAdmin, isOff, isPublicDomain, licencePayload, normaliseCode, REGIONS,
  SUSPENDED, txtProves, txtRecord,
} from "../_shared/rules.ts";

const NOT_SET_UP = "Docket isn't set up for this address. Ask your administrator for an invitation.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.action !== "string") return json({ error: "Send an action." }, 400);
  const client = db();
  try {
    switch (body.action) {
      case "lookup": return await lookup(client, request, body);
      case "join": return await join(client, request, body);
      case "licence": return await licence(client, request, body);
      case "setup_start": return await setupStart(client, request, body);
      case "setup_resend": return await setupResend(client, request, body);
      case "setup_confirm": return await setupConfirm(client, request, body);
      case "setup_hosting": return await withSetup(client, body, (setup) => setupHosting(client, setup, body));
      case "setup_status": return await withSetup(client, body, (setup) => setupStatus(client, setup));
      case "setup_domain_add": return await withSetup(client, body, (setup) => domainAdd(client, setup.organisation_id, body.domain));
      case "setup_domain_check": return await withSetup(client, body, (setup) => domainCheck(client, setup.organisation_id, body.domain));
      case "setup_domain_remove": return await withSetup(client, body, (setup) => domainRemove(client, setup.organisation_id, body.domain));
      case "domains": return await asAdmin(client, request, body, (org) => domainList(client, org.id));
      case "domain_add": return await asAdmin(client, request, body, (org) => domainAdd(client, org.id, body.domain));
      case "domain_check": return await asAdmin(client, request, body, (org) => domainCheck(client, org.id, body.domain));
      case "domain_remove": return await asAdmin(client, request, body, (org) => domainRemove(client, org.id, body.domain));
      default: return json({ error: "Unknown action." }, 400);
    }
  } catch (err) {
    return failed(err, "answer");
  }
});

const serverOf = (org: Row) => ({
  organisation: { id: org.id, name: org.name },
  server: { url: org.server_url, key: org.publishable_key },
  serverVersion: org.server_version,
});

async function lookup(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "lookup", 30)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const domain = domainOf(body.email);
  if (!domain) return json({ error: "Enter your work email." }, 400);
  const { data } = await client.from("domains").select("organisations!inner(*)").eq("domain", domain)
    .not("verified_at", "is", null).eq("organisations.state", "ready").maybeSingle();
  if (!data) return json({ error: NOT_SET_UP }, 404);
  return isOff(data.organisations, new Date()) ? json(SUSPENDED, 403) : json(serverOf(data.organisations));
}

async function join(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "join", 30)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  if (typeof body.organisation !== "string" || !UUID.test(body.organisation)) return json({ error: "That invitation link isn't whole." }, 400);
  const { data } = await client.from("organisations").select("*").eq("id", body.organisation).eq("state", "ready").maybeSingle();
  if (!data) return json({ error: "That invitation's organisation isn't in Docket." }, 404);
  return isOff(data, new Date()) ? json(SUSPENDED, 403) : json(serverOf(data));
}

/** Asked by the app at sign-in and every few hours. An organisation that isn't in Docket gets no licence at all. */
async function licence(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "licence", 60)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  if (typeof body.organisation !== "string" || !UUID.test(body.organisation)) return json({ error: "Send the organisation." }, 400);
  const { data: org } = await client.from("organisations").select("id, suspended_at, licensed_until").eq("id", body.organisation).eq("state", "ready").maybeSingle();
  if (!org) return json({ error: "That organisation isn't in Docket." }, 404);
  const now = new Date();
  const payload = licencePayload(org.id, !isOff(org, now), org.licensed_until, now);
  return json({ licence: payload, signature: await signLicence(payload) });
}

// ---- Setting up ----

/** Sends a 6-digit code to the address, through the directory's own sign-in, which is only ever used for this. */
async function sendEmailCode(email: string): Promise<boolean> {
  const res = await fetch(`${ownUrl()}/auth/v1/otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ownPublishableKey() },
    body: JSON.stringify({ email, create_user: true }),
  });
  if (!res.ok) console.error("otp", res.status, await res.text());
  return res.ok;
}

async function setupStart(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "setup_start", 5)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const code = normaliseCode(body.code);
  const email = cleanEmail(body.email);
  const firstName = cleanName(body.firstName, 60), lastName = cleanName(body.lastName, 60);
  const organisation = cleanName(body.organisation, 120);
  if (!code) return json({ error: "Enter the setup code Docket gave you, as XXXX-XXXX-XXXX." }, 400);
  if (!email) return json({ error: "Enter your work email." }, 400);
  if (isPublicDomain(domainOf(email)!)) return json({ error: "Use your work email: an address at your organisation's own domain." }, 400);
  if (!firstName || !lastName) return json({ error: "Enter your first and last name." }, 400);
  if (!organisation) return json({ error: "Enter your organisation's name." }, 400);

  const codeHash = await sha256(code);
  const { data: found } = await client.from("setup_codes").select("*").eq("code_hash", codeHash).maybeSingle();
  if (!found || found.used_at || new Date(found.expires_at) < new Date()) {
    return json({ error: "That setup code isn't right, or has already been used. Contact Docket for a new one." }, 403);
  }
  const { data: setup, error } = await client.from("setups").insert({
    code_hash: codeHash, email, first_name: firstName, last_name: lastName, organisation_name: organisation,
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
  }).select("id").single();
  if (error) throw error;
  if (!(await sendEmailCode(email))) return json({ error: "Docket couldn't send the code to that address. Check it and try again." }, 502);
  return json({ setupId: setup.id });
}

async function setupResend(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "setup_resend", 3)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  if (typeof body.setupId !== "string" || !UUID.test(body.setupId)) return json({ error: "Start again." }, 400);
  const { data: setup } = await client.from("setups").select("*").eq("id", body.setupId).is("email_confirmed_at", null).maybeSingle();
  if (!setup || new Date(setup.expires_at) < new Date()) return json({ error: "That setup has run out. Start again." }, 404);
  return (await sendEmailCode(setup.email)) ? json({ message: "Code sent." }) : json({ error: "Docket couldn't send the code. Try again." }, 502);
}

async function setupConfirm(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "setup_confirm", 10)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  if (typeof body.setupId !== "string" || !UUID.test(body.setupId)) return json({ error: "Start again." }, 400);
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code.trim())) return json({ error: "Enter the 6-digit code from the email." }, 400);
  const { data: setup } = await client.from("setups").select("*").eq("id", body.setupId).is("email_confirmed_at", null).maybeSingle();
  if (!setup || new Date(setup.expires_at) < new Date()) return json({ error: "That setup has run out. Start again." }, 404);

  const res = await fetch(`${ownUrl()}/auth/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ownPublishableKey() },
    body: JSON.stringify({ type: "email", email: setup.email, token: body.code.trim() }),
  });
  if (!res.ok) return json({ error: "That code isn't right, or has run out. Ask for a new one." }, 400);

  // The code is spent now, by whoever proves their email first.
  const { data: spent } = await client.from("setup_codes").update({ used_at: new Date().toISOString() })
    .eq("code_hash", setup.code_hash).is("used_at", null).select("code_hash");
  if (!spent?.length) return json({ error: "That setup code has already been used. Contact Docket for a new one." }, 403);

  const token = randomToken();
  const { error } = await client.from("setups").update({
    email_confirmed_at: new Date().toISOString(),
    token_hash: await sha256(token),
    expires_at: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
  }).eq("id", setup.id);
  if (error) throw error;
  return json({ token });
}

async function withSetup(client: Row, body: Row, then: (setup: Row) => Promise<Response>) {
  if (typeof body.token !== "string" || body.token.length < 20) return json({ error: "Start the setup again." }, 401);
  const { data: setup } = await client.from("setups").select("*").eq("token_hash", await sha256(body.token)).maybeSingle();
  if (!setup || new Date(setup.expires_at) < new Date()) return json({ error: "This setup has run out. Start it again with a new code." }, 401);
  if (body.action.startsWith("setup_domain") && !setup.organisation_id) return json({ error: "Choose where Docket keeps your organisation first." }, 409);
  return then(setup);
}

async function setupHosting(client: Row, setup: Row, body: Row) {
  if (setup.organisation_id) return setupStatus(client, setup);
  const region = typeof body.region === "string" && body.region in REGIONS ? body.region : null;
  if (!region) return json({ error: "Choose where your organisation's data is kept." }, 400);

  if (body.hosting === "docket") {
    const { data: hosting } = await client.from("connections").select("id").eq("purpose", "hosting").maybeSingle();
    if (!hosting) return json({ error: "Docket can't host new organisations just yet. Contact Docket, or use your own Supabase." }, 503);
    const { data: org, error } = await client.from("organisations").insert({
      name: setup.organisation_name, hosting: "docket", connection_id: hosting.id, region,
      admin_email: setup.email, admin_first_name: setup.first_name, admin_last_name: setup.last_name,
    }).select("*").single();
    if (error) throw error;
    await client.from("setups").update({ organisation_id: org.id }).eq("id", setup.id);
    await claimEmailDomain(client, org.id, setup.email);
    return setupStatus(client, { ...setup, organisation_id: org.id });
  }

  if (body.hosting === "own") {
    const clientId = Deno.env.get("SUPABASE_OAUTH_CLIENT_ID");
    if (!clientId) return json({ error: "Connecting your own Supabase isn't open just yet. Contact Docket." }, 503);
    await client.from("setups").update({ region }).eq("id", setup.id);
    const state = randomToken(24), verifier = randomToken(48);
    const { error } = await client.from("pending_connections").insert({ state, verifier, setup_id: setup.id });
    if (error) throw error;
    return json({ connectUrl: await consentAddress(clientId, state, verifier) });
  }
  return json({ error: "Choose Docket or your own Supabase." }, 400);
}

async function setupStatus(client: Row, setup: Row) {
  if (!setup.organisation_id) return json({ organisation: null });
  const { data: org } = await client.from("organisations").select("*").eq("id", setup.organisation_id).single();
  const domains = await domainRows(client, org.id);
  return json({
    organisation: {
      id: org.id, name: org.name, hosting: org.hosting, state: org.state, step: org.step, error: org.state === "failed" ? org.error : null,
      migrationsDone: org.detail?.migrationsDone ?? 0, migrationsTotal: org.detail?.migrationsTotal ?? 0,
      functionsDone: Object.keys(org.detail?.deployed ?? {}).length, functionsTotal: org.detail?.functionsTotal ?? 0,
    },
    domains,
    ...(org.state === "ready" ? { server: { url: org.server_url, key: org.publishable_key } } : {}),
  });
}

// ---- Domains ----

async function domainRows(client: Row, organisationId: string) {
  const { data } = await client.from("domains").select("domain, token, verified_at").eq("organisation_id", organisationId).order("domain");
  return (data ?? []).map((d: Row) => ({ domain: d.domain, verified: !!d.verified_at, record: txtRecord(d.domain, d.token) }));
}

const domainList = async (client: Row, organisationId: string) => json({ domains: await domainRows(client, organisationId) });

async function domainAdd(client: Row, organisationId: string, input: unknown) {
  const domain = cleanDomain(input);
  if (!domain) return json({ error: "Enter a domain, such as kraken.com." }, 400);
  if (isPublicDomain(domain)) return json({ error: `Anyone can have an address at "${domain}", so it can't lead to your organisation.` }, 400);
  const { data: owner } = await client.from("domains").select("organisation_id").eq("domain", domain).not("verified_at", "is", null).maybeSingle();
  if (owner && owner.organisation_id !== organisationId) {
    return json({ error: `"${domain}" already leads to another organisation in Docket. Contact Docket if it's yours.` }, 409);
  }
  await client.from("domains").upsert({ domain, organisation_id: organisationId, token: randomToken(18) }, { ignoreDuplicates: true });
  return domainList(client, organisationId);
}

/** Asks DNS, over HTTPS, for the proof. Only the record's name leaves Docket. */
async function txtAnswers(name: string): Promise<string[]> {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, { headers: { Accept: "application/dns-json" } });
  if (!res.ok) throw new Error(`DNS: HTTP ${res.status}`);
  const body = await res.json();
  return (body.Answer ?? []).filter((a: Row) => a.type === 16).map((a: Row) => String(a.data));
}

async function domainCheck(client: Row, organisationId: string, input: unknown) {
  const domain = cleanDomain(input);
  const { data: row } = domain
    ? await client.from("domains").select("*").eq("domain", domain).eq("organisation_id", organisationId).maybeSingle()
    : { data: null };
  if (!row) return json({ error: "Add that domain first." }, 404);
  if (!row.verified_at) {
    const record = txtRecord(row.domain, row.token);
    const proved = txtProves(await txtAnswers(record.name), row.token);
    const now = new Date().toISOString();
    if (proved) {
      const { error } = await client.from("domains").update({ verified_at: now, checked_at: now }).eq("domain", row.domain).eq("organisation_id", organisationId);
      if (error?.code === "23505") return json({ error: `"${row.domain}" already leads to another organisation in Docket.` }, 409);
      if (error) throw error;
      // Another organisation's claim on it can never be proved now.
      await client.from("domains").delete().eq("domain", row.domain).neq("organisation_id", organisationId);
    } else {
      await client.from("domains").update({ checked_at: now }).eq("domain", row.domain).eq("organisation_id", organisationId);
      return json({ verified: false, domains: await domainRows(client, organisationId),
        message: `Docket can't see the record for "${row.domain}" yet. DNS can take an hour or so to catch up.` });
    }
  }
  return json({ verified: true, domains: await domainRows(client, organisationId) });
}

async function domainRemove(client: Row, organisationId: string, input: unknown) {
  const domain = cleanDomain(input);
  if (!domain) return json({ error: "Enter a domain." }, 400);
  await client.from("domains").delete().eq("domain", domain).eq("organisation_id", organisationId);
  return domainList(client, organisationId);
}

/** A global admin of the organisation, as its own server says: their token goes to it, not to us. */
async function asAdmin(client: Row, request: Request, body: Row, then: (org: Row) => Promise<Response>) {
  if (await tooMany(client, request, "admin", 60)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const bearer = request.headers.get("Authorization") ?? "";
  if (typeof body.organisation !== "string" || !UUID.test(body.organisation) || !bearer.startsWith("Bearer ")) return json({ error: "Sign in again." }, 401);
  const { data: org } = await client.from("organisations").select("*").eq("id", body.organisation).eq("state", "ready").maybeSingle();
  if (!org) return json({ error: "That organisation isn't in Docket." }, 404);
  if (isOff(org, new Date())) return json(SUSPENDED, 403);
  const res = await fetch(`${org.server_url}/functions/v1/access_role_administration?resource=me`, {
    headers: { Authorization: bearer, apikey: org.publishable_key },
  });
  if (!res.ok) return json({ error: "Sign in again." }, 401);
  const me = await res.json().catch(() => ({}));
  if (!isGlobalAdmin(me.permissions)) return json({ error: "Only an administrator can change which domains lead to your organisation." }, 403);
  return then(org);
}
