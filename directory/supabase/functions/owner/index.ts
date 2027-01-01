// Docket Admin's calls. The caller is one of Docket's owners: signed in to this project's own Auth with their
// authenticator (aal2) and listed in owners. Every change is written to owner_events.
//   overview                                   every organisation, and every setup code
//   code_create   {note}                       a new setup code, shown once, good for 30 days
//   code_revoke   {codeHash}                   revokes a code nobody has used yet
//   suspend       {organisation, note?}        switches an organisation off; nothing is deleted
//   resume        {organisation}               switches it on again
//   until         {organisation, day | null}   the last day it is paid for (YYYY-MM-DD), or none
//   retry         {organisation}               tries a failed setup or a failing upgrade again, from the step it stopped at
//   upgrades      {organisation, mode}         auto: brought to each server release; manual: deployed by hand
//   reconnect_link {organisation}              a link, shown once and good for 7 days, that lets an organisation on
//                                              its own Supabase give Docket its access back
//   address_add   {organisation, email}        an address that signs in there, by hand
//   usage         {organisation, month?}       its last 90 days of storage and downloads, Docket's adjustments
//                                              and the month's statement (YYYY-MM, this month if none)
//   statement     {month}                      every hosted organisation's statement for a month
//   storage_adjust      {organisation, gb, reason, endsOn?}  adds (or takes away) gigabytes of allowance
//   storage_adjust_end  {organisation, adjustment}            ends an adjustment from today
import { db, failed, json, ownPublishableKey, ownUrl, randomToken, sha256, tooMany } from "../_shared/base.ts";
import { addressHash } from "../_shared/setup.ts";
import { aalOf, cleanEmail, cleanMonth, cleanName, isOff, paidUntil, RECONNECT_DAYS, setupCode, statement, type UsageDay } from "../_shared/rules.ts";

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
      case "upgrades":
      case "reconnect_link":
      case "address_add":
      case "storage_adjust":
      case "storage_adjust_end":
        return await withOrganisation(client, body, (org) => change(client, who, org, body));
      case "usage": return await withOrganisation(client, body, (org) => usage(client, org, body));
      case "statement": return await statements(client, body);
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
    .select("id, name, hosting, region, project_ref, state, step, error, server_version, upgrades, suspended_at, suspended_note, licensed_until, admin_email, connection_id, server_secret_hash, created_at, attempts, addresses(count), connections(lost_at)")
    .order("name");
  if (error) throw error;
  const { data: codes, error: codesError } = await client.from("setup_codes")
    .select("code_hash, note, expires_at, used_at, revoked_at, created_at, setups(organisation_name, email)")
    .order("created_at", { ascending: false });
  if (codesError) throw codesError;
  const { data: latestRelease } = await client.from("server_releases").select("version").order("version", { ascending: false }).limit(1).maybeSingle();
  // Each organisation's latest day of storage, for the list.
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  const { data: recent, error: recentError } = await client.from("usage_days").select("*").gte("day", since).order("day");
  if (recentError) throw recentError;
  const latest = new Map<string, Row>((recent ?? []).map((d: Row) => [d.organisation_id, d]));
  return json({
    // The newest server release, which organisations with automatic upgrades are brought to.
    latestVersion: latestRelease?.version ?? null,
    organisations: (orgs ?? []).map((o: Row) => ({
      id: o.id, name: o.name, hosting: o.hosting, region: o.region, projectRef: o.project_ref, state: o.state, step: o.step,
      // A setup that stopped, or an upgrade that keeps failing while it goes on working on the release it had.
      error: o.state === "failed" || o.state === "ready" ? o.error : null, attempts: o.attempts ?? 0,
      // Partway through an upgrade: its database may be on the new release and its functions not yet.
      upgrading: o.state === "ready" && !!o.step,
      connectionLost: !!o.connections?.lost_at,
      serverVersion: o.server_version, upgrades: o.upgrades,
      suspendedAt: o.suspended_at, suspendedNote: o.suspended_note, licensedUntil: o.licensed_until, adminEmail: o.admin_email,
      // Whether the directory can tell its server it was switched off (through a connection), and whether the server
      // tells the directory who it invites.
      reachable: !!o.connection_id, linked: !!o.server_secret_hash,
      addresses: o.addresses?.[0]?.count ?? 0, createdAt: o.created_at,
      storage: latest.has(o.id) ? dayOut(latest.get(o.id)!) : null,
    })),
    codes: (codes ?? []).map((c: Row) => ({
      codeHash: c.code_hash, note: c.note, expiresAt: c.expires_at, usedAt: c.used_at, revokedAt: c.revoked_at, createdAt: c.created_at,
      // Who used it, as they typed it: the organisation they were setting up.
      usedBy: c.setups?.[0]?.organisation_name ?? null,
    })),
  });
}

const dayOut = (d: Row) => ({
  day: d.day, storedBytes: Number(d.stored_bytes), objectsBytes: d.objects_bytes === null ? null : Number(d.objects_bytes),
  people: d.people, allowanceBytes: d.allowance_bytes === null ? null : Number(d.allowance_bytes),
  extraOn: d.extra_on, extraMaxGb: d.extra_max_gb, downloads: d.downloads, downloadBytes: Number(d.download_bytes),
});

const thisMonth = () => new Date().toISOString().slice(0, 7);

/** The usage rows of a month, oldest first. */
async function monthDays(client: Row, month: string, organisationId?: string): Promise<Row[]> {
  const [year, m] = month.split("-").map(Number);
  const next = m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, "0")}-01`;
  let query = client.from("usage_days").select("*").gte("day", `${month}-01`).lt("day", next).order("day");
  if (organisationId) query = query.eq("organisation_id", organisationId);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

const asUsage = (d: Row): UsageDay => ({
  day: String(d.day), stored_bytes: Number(d.stored_bytes), allowance_bytes: d.allowance_bytes === null ? null : Number(d.allowance_bytes),
  extra_on: d.extra_on === true, extra_max_gb: Number(d.extra_max_gb ?? 0), download_bytes: Number(d.download_bytes ?? 0),
});

async function usage(client: Row, org: Row, body: Row) {
  const month = body.month === undefined ? thisMonth() : cleanMonth(body.month);
  if (!month) return json({ error: "Pick a month (YYYY-MM)." }, 400);
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const { data: days, error } = await client.from("usage_days").select("*").eq("organisation_id", org.id).gte("day", since).order("day");
  if (error) throw error;
  const { data: adjustments, error: adjustError } = await client.from("storage_adjustments").select("*").eq("organisation_id", org.id).order("made_at", { ascending: false });
  if (adjustError) throw adjustError;
  return json({
    days: (days ?? []).map(dayOut),
    adjustments: (adjustments ?? []).map((a: Row) => ({
      id: a.id, gb: a.gb, reason: a.reason, endsOn: a.ends_on, madeBy: a.made_by_email, madeAt: a.made_at, endedAt: a.ended_at,
    })),
    statement: statement((await monthDays(client, month, org.id)).map(asUsage), month),
  });
}

async function statements(client: Row, body: Row) {
  const month = cleanMonth(body.month);
  if (!month) return json({ error: "Pick a month (YYYY-MM)." }, 400);
  const days = await monthDays(client, month);
  const { data: orgs, error } = await client.from("organisations").select("id, name").eq("hosting", "docket").order("name");
  if (error) throw error;
  return json({
    month,
    organisations: (orgs ?? []).map((o: Row) => ({
      id: o.id, name: o.name,
      ...statement(days.filter((d) => d.organisation_id === o.id).map(asUsage), month),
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
      // A failing upgrade is tried again at once, from the step it stopped at; the organisation stays ready meanwhile.
      if (org.state === "ready" && (org.step || org.error)) {
        await save({ attempts: 0, error: null });
        await log(client, who, "retried", org.id, { step: org.step, upgrade: true });
        return json({ message: org.upgrades === "auto"
          ? `"${org.name}"'s upgrade will be tried again within a minute.`
          : `"${org.name}"'s error is cleared, but its upgrades are by hand, so nothing is tried until they are automatic.` });
      }
      if (org.state !== "failed") return json({ error: `"${org.name}" hasn't stopped, so there is nothing to try again.` }, 409);
      await save({ state: "setting_up", attempts: 0, error: null });
      await log(client, who, "retried", org.id, { step: org.step });
      return json({ message: `"${org.name}" will be tried again within a minute.` });
    }
    case "upgrades": {
      if (body.mode !== "auto" && body.mode !== "manual") return json({ error: "Choose automatic or by hand." }, 400);
      if (org.state !== "ready") return json({ error: `"${org.name}" isn't set up yet, so its upgrades can't be changed.` }, 409);
      if (org.upgrades === body.mode) return json({ error: `"${org.name}"'s upgrades are already ${body.mode === "auto" ? "automatic" : "by hand"}.` }, 409);
      await save({ upgrades: body.mode, attempts: 0 });
      await log(client, who, "upgrades_changed", org.id, { mode: body.mode });
      if (body.mode === "auto") return json({ message: `"${org.name}" is brought to each server release from now on, starting within a minute if it is behind.` });
      return json({ message: org.step
        ? `"${org.name}"'s upgrades are by hand now. It stopped partway through one, so deploy the rest of that release to it by hand.`
        : `"${org.name}"'s upgrades are by hand now. New server releases leave it alone.` });
    }
    case "reconnect_link": {
      if (org.hosting !== "own" || !org.connection_id) return json({ error: `"${org.name}" doesn't run on its own Supabase, so there is nothing to reconnect.` }, 409);
      const token = randomToken(32);
      const expiresAt = new Date(Date.now() + RECONNECT_DAYS * 86_400_000).toISOString();
      // A new link replaces any earlier one.
      await save({ reconnect_hash: await sha256(token), reconnect_expires_at: expiresAt });
      await log(client, who, "reconnect_link_made", org.id);
      return json({ link: `${ownUrl()}/functions/v1/supabase_connect?reconnect=${token}`, expiresAt });
    }
    case "storage_adjust": {
      const gb = body.gb;
      if (typeof gb !== "number" || !Number.isInteger(gb) || gb === 0 || Math.abs(gb) > 100_000) {
        return json({ error: "Enter whole gigabytes to add or take away, up to 100,000." }, 400);
      }
      const reason = cleanName(body.reason, 200);
      if (!reason) return json({ error: "Say why, in one line of 200 characters or fewer." }, 400);
      const lastDay = paidUntil(body.endsOn ?? null);
      if (lastDay === undefined) return json({ error: "Pick the last day it counts (YYYY-MM-DD), or none." }, 400);
      const endsOn = lastDay === null ? null : String(body.endsOn);
      const { error } = await client.from("storage_adjustments")
        .insert({ organisation_id: org.id, gb, reason, ends_on: endsOn, made_by: who.id, made_by_email: who.email });
      if (error) throw error;
      // Told again at the next daily read, today's included.
      await save({ usage_read_on: null });
      await log(client, who, "storage_adjusted", org.id, { gb, reason, endsOn });
      return json({ message: `"${org.name}" has ${gb > 0 ? `${gb} GB more` : `${-gb} GB less`} storage${endsOn ? ` to the end of ${endsOn}` : ""}. Its server is told at the next daily read, from 03:00 UTC.` });
    }
    case "storage_adjust_end": {
      if (typeof body.adjustment !== "string" || !UUID.test(body.adjustment)) return json({ error: "Pick an adjustment." }, 400);
      const { data, error } = await client.from("storage_adjustments").update({ ended_at: new Date().toISOString() })
        .eq("id", body.adjustment).eq("organisation_id", org.id).is("ended_at", null).select("gb, reason");
      if (error) throw error;
      if (!data?.length) return json({ error: "That adjustment has already ended." }, 409);
      await save({ usage_read_on: null });
      await log(client, who, "storage_adjustment_ended", org.id, { gb: data[0].gb, reason: data[0].reason });
      return json({ message: `That adjustment to "${org.name}" has ended. Its server is told at the next daily read, from 03:00 UTC.` });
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
