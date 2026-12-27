// Docket Admin's calls. The caller is one of Docket's owners: signed in to this project's own Auth with their
// authenticator (aal2) and listed in owners. Every change is written to owner_events.
//   overview                                   every organisation, and every setup code
//   code_create   {note}                       a new setup code, shown once, good for 30 days
//   code_revoke   {codeHash}                   revokes a code nobody has used yet
//   suspend       {organisation, note?}        switches an organisation off; nothing is deleted
//   resume        {organisation}               switches it on again
//   until         {organisation, day | null}   the last day it is paid for (YYYY-MM-DD), or none
//   retry         {organisation}               tries a failed setup again from the step it stopped at
//   address_add   {organisation, email}        an address that signs in there, by hand
import { db, failed, json, ownPublishableKey, ownUrl, sha256, tooMany } from "../_shared/base.ts";
import { addressHash } from "../_shared/setup.ts";
import { aalOf, cleanEmail, cleanName, isOff, paidUntil, setupCode } from "../_shared/rules.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_DAYS = 30;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type Owner = { id: string; email: string };

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.action !== "string") return json({ error: "Send an action." }, 400);
  const client = db();
  try {
    const who = await owner(client, request);
    if (who instanceof Response) return who;
    switch (body.action) {
      case "overview": return await overview(client);
      case "code_create": return await codeCreate(client, who, body);
      case "code_revoke": return await codeRevoke(client, who, body);
      case "suspend":
      case "resume":
      case "until":
      case "retry":
      case "address_add":
        return await withOrganisation(client, body, (org) => change(client, who, org, body));
      default: return json({ error: "Unknown action." }, 400);
    }
  } catch (err) {
    return failed(err, "answer");
  }
});

/** The caller, if they are an owner who has given their authenticator code; otherwise the refusal to send. */
async function owner(client: Row, request: Request): Promise<Owner | Response> {
  if (await tooMany(client, request, "owner", 120)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const bearer = request.headers.get("Authorization") ?? "";
  if (!bearer.startsWith("Bearer ")) return json({ error: "Sign in again." }, 401);
  // Auth checks the token; only then is what it says about itself believed.
  const res = await fetch(`${ownUrl()}/auth/v1/user`, { headers: { Authorization: bearer, apikey: ownPublishableKey() } });
  if (!res.ok) return json({ error: "Sign in again." }, 401);
  const user = await res.json().catch(() => null);
  if (typeof user?.id !== "string") return json({ error: "Sign in again." }, 401);
  if (aalOf(bearer.slice(7)) !== "aal2") return json({ error: "Enter your authenticator code first." }, 403);
  const { data } = await client.from("owners").select("user_id").eq("user_id", user.id).maybeSingle();
  if (!data) return json({ error: "Only Docket's owners can use Docket Admin." }, 403);
  return { id: user.id, email: typeof user.email === "string" ? user.email : "" };
}

async function log(client: Row, who: Owner, action: string, organisationId: string | null, detail: Row = {}) {
  const { error } = await client.from("owner_events").insert({ user_id: who.id, email: who.email, action, organisation_id: organisationId, detail });
  if (error) throw error;
}

async function overview(client: Row) {
  const { data: orgs, error } = await client.from("organisations")
    .select("id, name, hosting, region, project_ref, state, step, error, server_version, upgrades, suspended_at, suspended_note, licensed_until, admin_email, connection_id, server_secret_hash, created_at, addresses(count)")
    .order("name");
  if (error) throw error;
  const { data: codes, error: codesError } = await client.from("setup_codes")
    .select("code_hash, note, expires_at, used_at, revoked_at, created_at, setups(organisation_name, email)")
    .order("created_at", { ascending: false });
  if (codesError) throw codesError;
  return json({
    organisations: (orgs ?? []).map((o: Row) => ({
      id: o.id, name: o.name, hosting: o.hosting, region: o.region, projectRef: o.project_ref, state: o.state, step: o.step,
      error: o.state === "failed" ? o.error : null, serverVersion: o.server_version, upgrades: o.upgrades,
      suspendedAt: o.suspended_at, suspendedNote: o.suspended_note, licensedUntil: o.licensed_until, adminEmail: o.admin_email,
      // Whether the directory can tell its server it was switched off (through a connection), and whether the server
      // tells the directory who it invites.
      reachable: !!o.connection_id, linked: !!o.server_secret_hash,
      addresses: o.addresses?.[0]?.count ?? 0, createdAt: o.created_at,
    })),
    codes: (codes ?? []).map((c: Row) => ({
      codeHash: c.code_hash, note: c.note, expiresAt: c.expires_at, usedAt: c.used_at, revokedAt: c.revoked_at, createdAt: c.created_at,
      // Who used it, as they typed it: the organisation they were setting up.
      usedBy: c.setups?.[0]?.organisation_name ?? null,
    })),
  });
}

async function codeCreate(client: Row, who: Owner, body: Row) {
  const note = body.note === undefined || body.note === "" ? "" : cleanName(body.note, 120);
  if (note === null) return json({ error: "Keep the note to one line of 120 characters or fewer." }, 400);
  const code = setupCode(crypto.getRandomValues(new Uint8Array(12)));
  const codeHash = await sha256(code);
  const expiresAt = new Date(Date.now() + CODE_DAYS * 86400_000).toISOString();
  const { error } = await client.from("setup_codes").insert({ code_hash: codeHash, note, expires_at: expiresAt });
  if (error) throw error;
  await log(client, who, "code_created", null, { note });
  return json({ code, codeHash, expiresAt });
}

async function codeRevoke(client: Row, who: Owner, body: Row) {
  if (typeof body.codeHash !== "string" || !/^[0-9a-f]{64}$/.test(body.codeHash)) return json({ error: "Pick a setup code." }, 400);
  const { data, error } = await client.from("setup_codes").update({ revoked_at: new Date().toISOString() })
    .eq("code_hash", body.codeHash).is("used_at", null).is("revoked_at", null).select("note");
  if (error) throw error;
  if (!data?.length) return json({ error: "That code has already been used or revoked." }, 409);
  await log(client, who, "code_revoked", null, { note: data[0].note });
  return json({ message: "Code revoked." });
}

async function withOrganisation(client: Row, body: Row, then: (org: Row) => Promise<Response>) {
  if (typeof body.organisation !== "string" || !UUID.test(body.organisation)) return json({ error: "Pick an organisation." }, 400);
  const { data: org } = await client.from("organisations").select("*").eq("id", body.organisation).maybeSingle();
  if (!org) return json({ error: "That organisation isn't in the directory." }, 404);
  return then(org);
}

async function change(client: Row, who: Owner, org: Row, body: Row): Promise<Response> {
  const save = async (fields: Row) => {
    const { error } = await client.from("organisations").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", org.id);
    if (error) throw error;
  };
  // Its own server is told within a minute through its connection; one without a connection only through the
  // directory's refusals and the app's licence check.
  const told = org.connection_id
    ? "Its server is told within a minute."
    : "Its server can't be reached from here, so its people are stopped at sign-in and Docket closes within six hours.";
  switch (body.action) {
    case "suspend": {
      const note = body.note === undefined || body.note === "" ? "" : cleanName(body.note, 200);
      if (note === null) return json({ error: "Keep the note to one line of 200 characters or fewer." }, 400);
      if (org.suspended_at) return json({ error: `"${org.name}" is already switched off.` }, 409);
      await save({ suspended_at: new Date().toISOString(), suspended_note: note });
      await log(client, who, "suspended", org.id, { note });
      return json({ message: `"${org.name}" is switched off. ${told}` });
    }
    case "resume": {
      if (!org.suspended_at) return json({ error: `"${org.name}" isn't switched off.` }, 409);
      await save({ suspended_at: null, suspended_note: "" });
      await log(client, who, "resumed", org.id);
      const stillOff = isOff({ ...org, suspended_at: null }, new Date());
      return json({ message: stillOff ? `"${org.name}" is switched on again, but its paid period is over, so it stays off until that changes.` : `"${org.name}" is switched on again. ${told}` });
    }
    case "until": {
      const until = paidUntil(body.day);
      if (until === undefined) return json({ error: "Pick a day, or none." }, 400);
      await save({ licensed_until: until });
      await log(client, who, "paid_until", org.id, { day: body.day ?? null });
      return json({ message: until ? `"${org.name}" is paid for to the end of ${body.day}.` : `"${org.name}" has no end date.` });
    }
    case "retry": {
      if (org.state !== "failed") return json({ error: `"${org.name}" hasn't stopped, so there is nothing to try again.` }, 409);
      await save({ state: "setting_up", attempts: 0, error: null });
      await log(client, who, "retried", org.id, { step: org.step });
      return json({ message: `"${org.name}" will be tried again within a minute.` });
    }
    case "address_add": {
      const email = cleanEmail(body.email);
      if (!email) return json({ error: "Enter an email address." }, 400);
      const { error } = await client.from("addresses").upsert({ address_hash: await addressHash(email), organisation_id: org.id }, { ignoreDuplicates: true });
      if (error) throw error;
      // The address itself isn't kept anywhere, the log included.
      await log(client, who, "address_added", org.id);
      return json({ message: `${email} now signs in to "${org.name}".` });
    }
  }
  return json({ error: "Unknown action." }, 400);
}
