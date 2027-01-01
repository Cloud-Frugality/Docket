// The directory, as the Windows app asks it. Every call is a POST naming an action.
//
// Before anyone signs in:
//   lookup   {email}                 the server for an address an organisation has invited, or several to pick from;
//                                    while its company is being guessed at, {emailCode: true} and a code emailed to it
//   lookup_confirm {email, code}     that code: the server, as lookup gives it
//   join    {organisation}          the server for an invitation's organisation
//   licence  {organisation}          whether it is switched on, signed, so the app can't be told otherwise
// Setting up a new organisation, with a setup code Docket gave them:
//   setup_start   {code, email, firstName, lastName, organisation}   emails a 6-digit code
//   setup_resend  {setupId}
//   setup_confirm {setupId, code}    gives the token for the rest
//   setup_hosting {token, hosting: "docket" | "own", region}         "own" gives Supabase's consent address
//   setup_finish  {token, finish}    the value Supabase's consent came back to the app with: makes the organisation
//   setup_status  {token}            how the new server is coming on, and its address once ready
// An organisation's own server, with its DIRECTORY_SECRET in x-docket-server:
//   addresses {organisation, add?, remove?}   who it has invited, and who it has removed
import { atLimit, db, failed, giveBack, json, overLimit, ownPublishableKey, ownUrl, randomToken, sha256, signLicence, tooMany } from "../_shared/base.ts";
import { addressHash, consentAddress, rememberAdmin } from "../_shared/setup.ts";
import {
  callerAddress, cleanAddresses, cleanEmail, cleanName, domainOf, EMAIL_CODES, isOff, isPublicDomain, licencePayload, lookupStep, missCounts, normaliseCode, personName, REGIONS,
  SUSPENDED,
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
      case "lookup_confirm": return await lookupConfirm(client, request, body);
      case "join": return await join(client, request, body);
      case "licence": return await licence(client, request, body);
      case "setup_start": return await setupStart(client, request, body);
      case "setup_resend": return await setupResend(client, request, body);
      case "setup_confirm": return await setupConfirm(client, request, body);
      case "setup_hosting": return await withSetup(client, body, (setup) => setupHosting(client, setup, body));
      case "setup_finish": return await withSetup(client, body, (setup) => setupFinish(client, setup, body));
      case "setup_status": return await withSetup(client, body, (setup) => setupStatus(client, setup));
      case "addresses": return await addresses(client, request, body);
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
  if (await tooMany(client, request, "lookup", 30, true)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const email = cleanEmail(body.email);
  if (!email) return json({ error: "Enter your work email." }, 400);
  // Addresses nobody invited, counted by where they come from and the company they guess at (missCounts). A
  // person mistypes now and then; a list of guessed addresses misses again and again, and would learn who works where.
  const counts = missCounts(callerAddress(request.headers), email);
  const sources = counts.filter((c) => !c.domain);
  const company = counts.find((c) => c.domain);
  let sourceOver = false;
  for (const { key, limit } of sources) sourceOver ||= await atLimit(client, key, limit, 3600, true);
  // The company's place is taken now, in one step with its count, so a burst of lookups at once can't all find room
  // under it. An address that turns out to be invited gives it back: only misses count.
  const domainOver = !sourceOver && !!company && await overLimit(client, company.key, company.limit, 3600, true);
  const step = lookupStep(sourceOver, domainOver);
  if (step === "refuse") return json({ error: "Too many addresses that aren't set up. Wait an hour and try again." }, 429);
  if (step === "code") return await askForCode(client, request, email);

  const found = await organisationsFor(client, email);
  if (!found) {
    if (company) await giveBack(client, company.key);
    return json({ error: "Docket couldn't look that up. Try again." }, 500);
  }
  if (!found.length) {
    // The company's miss was counted when its place was taken.
    for (const { key, limit } of sources) await overLimit(client, key, limit, 3600, true);
    return json({ error: NOT_SET_UP }, 404);
  }
  if (company) await giveBack(client, company.key);
  return answerWith(found);
}

/** The ready organisations that have invited an address, or null when they couldn't be read. */
async function organisationsFor(client: Row, email: string): Promise<Row[] | null> {
  const { data, error } = await client.from("addresses").select("organisations!inner(*)").eq("address_hash", await addressHash(email))
    .eq("organisations.state", "ready");
  return error ? null : (data ?? []).map((r: Row) => r.organisations);
}

function answerWith(found: Row[]) {
  const on = found.filter((o) => !isOff(o, new Date())).sort((a, b) => a.name.localeCompare(b.name));
  if (!on.length) return json(SUSPENDED, 403);
  // Someone in two organisations' Dockets picks which one they mean.
  return json(on.length === 1 ? serverOf(on[0]) : { choices: on.map(serverOf) });
}

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

/**
 * A lookup while its company is being guessed at: a code is emailed to the address, and the server comes with the
 * code (lookup_confirm). Every caller gets the same answer at once, invited or not, and only an invited address is
 * emailed, a few times an hour at most, so a list of guesses learns nothing and floods nobody.
 */
async function askForCode(client: Row, request: Request, email: string) {
  if (await overLimit(client, `lookup_code:${callerAddress(request.headers)}`, EMAIL_CODES.askedAnHour, 3600, true)) {
    return json({ error: "Too many tries. Wait an hour and try again." }, 429);
  }
  const found = await organisationsFor(client, email);
  // Counted whether or not the address is invited, so both take the same time.
  const sendable = !(await overLimit(client, `lookup_code_sent:${await addressHash(email)}`, EMAIL_CODES.sentAnHour, 3600, true));
  // Sent after the answer, so how long the email takes doesn't say whether one went.
  if (found?.length && sendable) EdgeRuntime.waitUntil(sendEmailCode(email));
  return json({ emailCode: true, message: "Docket emailed a code to this address. Enter it to carry on." }, 202);
}

/** The code a lookup emailed, with its address: the server for it, as lookup gives it. */
async function lookupConfirm(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "lookup_confirm", 10, true)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const email = cleanEmail(body.email);
  if (!email) return json({ error: "Enter your work email." }, 400);
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code.trim())) return json({ error: "Enter the 6-digit code from the email." }, 400);
  // However many addresses the guesses come from, an address gets ten tries a day at its code.
  if (await overLimit(client, `lookup_confirm_addr:${await addressHash(email)}`, EMAIL_CODES.triesADay, 24 * 3600, true)) {
    return json({ error: "Too many wrong codes. Try again tomorrow." }, 429);
  }
  if (!(await emailCodeRight(email, body.code.trim()))) return json({ error: "That code isn't right, or has run out. Ask for a new one." }, 400);
  const found = await organisationsFor(client, email);
  if (!found) return json({ error: "Docket couldn't look that up. Try again." }, 500);
  return found.length ? answerWith(found) : json({ error: NOT_SET_UP }, 404);
}

/** A server saying who it has invited and who it has removed, so the app finds it from their address. */
async function addresses(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "addresses", 120)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const secret = request.headers.get("x-docket-server") ?? "";
  if (typeof body.organisation !== "string" || !UUID.test(body.organisation) || secret.length < 20) return json({ error: "Not allowed." }, 401);
  const { data: org } = await client.from("organisations").select("id, server_secret_hash").eq("id", body.organisation).maybeSingle();
  if (!org?.server_secret_hash || org.server_secret_hash !== await sha256(secret)) return json({ error: "Not allowed." }, 401);
  const add = cleanAddresses(body.add), remove = cleanAddresses(body.remove);
  if (!add || !remove) return json({ error: "Send at most 50 addresses." }, 400);
  if (add.length) {
    const rows = await Promise.all(add.map(async (e) => ({ address_hash: await addressHash(e), organisation_id: org.id })));
    const { error } = await client.from("addresses").upsert(rows, { ignoreDuplicates: true });
    if (error) throw error;
  }
  if (remove.length) {
    const hashes = await Promise.all(remove.map(addressHash));
    const { error } = await client.from("addresses").delete().eq("organisation_id", org.id).in("address_hash", hashes);
    if (error) throw error;
  }
  return json({ added: add.length, removed: remove.length });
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

/** Whether a code sendEmailCode sent to the address is right and hasn't run out. It is spent either way. */
async function emailCodeRight(email: string, code: string): Promise<boolean> {
  const res = await fetch(`${ownUrl()}/auth/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ownPublishableKey() },
    body: JSON.stringify({ type: "email", email, token: code }),
  });
  await res.body?.cancel();
  return res.ok;
}

async function setupStart(client: Row, request: Request, body: Row) {
  if (await tooMany(client, request, "setup_start", 5)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const code = normaliseCode(body.code);
  const email = cleanEmail(body.email);
  const firstName = personName(body.firstName), lastName = personName(body.lastName);
  const organisation = cleanName(body.organisation, 120);
  if (!code) return json({ error: "Enter the setup code Docket gave you, as XXXX-XXXX-XXXX." }, 400);
  if (!email) return json({ error: "Enter your work email." }, 400);
  if (isPublicDomain(domainOf(email)!)) return json({ error: "Use your work email: an address at your organisation's own domain." }, 400);
  if (!firstName || !lastName) return json({ error: "Enter your first and last name, in letters only (spaces, hyphens and apostrophes are fine)." }, 400);
  if (!organisation) return json({ error: "Enter your organisation's name." }, 400);

  const codeHash = await sha256(code);
  const { data: found } = await client.from("setup_codes").select("*").eq("code_hash", codeHash).maybeSingle();
  if (!found || found.used_at || found.revoked_at || new Date(found.expires_at) < new Date()) {
    return json({ error: "That setup code isn't right, or has already been used. Contact Docket for a new one." }, 403);
  }
  // A code starts a handful of setups a day at most, so it can't open setup after setup to guess one address's code.
  if (await overLimit(client, `setup_start_code:${codeHash}`, 5, 24 * 3600)) {
    return json({ error: "That setup code has been tried too often today. Try again tomorrow, or contact Docket." }, 429);
  }
  const fields = {
    first_name: firstName, last_name: lastName, organisation_name: organisation,
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
  };
  // Starting again with the same code and address carries on the same setup, with the tries it has left.
  const { data: open } = await client.from("setups").select("id").eq("code_hash", codeHash).eq("email", email)
    .is("email_confirmed_at", null).gt("expires_at", new Date().toISOString()).limit(1).maybeSingle();
  let setupId: string;
  if (open) {
    const { error } = await client.from("setups").update(fields).eq("id", open.id);
    if (error) throw error;
    setupId = open.id;
  } else {
    const { data: setup, error } = await client.from("setups").insert({ code_hash: codeHash, email, ...fields }).select("id").single();
    if (error) throw error;
    setupId = setup.id;
  }
  if (!(await sendEmailCode(email))) return json({ error: "Docket couldn't send the code to that address. Check it and try again." }, 502);
  return json({ setupId });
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
  // However many addresses the guesses come from, and however many setups they open, an address gets ten tries a
  // day at its code, and so does each setup code.
  const day = 24 * 3600;
  if (await overLimit(client, `setup_confirm:${setup.id}`, 10, day)
    || await overLimit(client, `setup_confirm_addr:${await addressHash(setup.email)}`, 10, day)
    || await overLimit(client, `setup_confirm_code:${setup.code_hash}`, 10, day)) {
    return json({ error: "Too many wrong codes. Try again tomorrow." }, 429);
  }

  if (!(await emailCodeRight(setup.email, body.code.trim()))) return json({ error: "That code isn't right, or has run out. Ask for a new one." }, 400);

  // The code is spent now, by whoever proves their email first.
  const { data: spent } = await client.from("setup_codes").update({ used_at: new Date().toISOString() })
    .eq("code_hash", setup.code_hash).is("used_at", null).is("revoked_at", null).select("code_hash");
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
  return then(setup);
}

async function setupHosting(client: Row, setup: Row, body: Row) {
  if (setup.organisation_id) return setupStatus(client, setup);
  if (await overLimit(client, `setup_hosting:${setup.id}`, 10, 60)) return json({ error: "Too many tries. Wait a minute and try again." }, 429);
  const region = typeof body.region === "string" && body.region in REGIONS ? body.region : null;
  if (!region) return json({ error: "Choose where your organisation's data is kept." }, 400);

  if (body.hosting === "docket") {
    const { data: hosting } = await client.from("connections").select("id").eq("purpose", "hosting").maybeSingle();
    if (!hosting) return json({ error: "Docket can't host new organisations just yet. Contact Docket, or choose your own cloud account." }, 503);
    const org = await makeOrganisation(client, setup, { hosting: "docket", connection_id: hosting.id, region });
    return setupStatus(client, { ...setup, organisation_id: org?.id ?? null });
  }

  if (body.hosting === "own") {
    const clientId = Deno.env.get("OAUTH_CLIENT_ID");
    if (!clientId) return json({ error: "Connecting your own Supabase isn't open just yet. Contact Docket." }, 503);
    await client.from("setups").update({ region }).eq("id", setup.id);
    const state = randomToken(24), verifier = randomToken(48);
    const { error } = await client.from("pending_connections").insert({ state, verifier, setup_id: setup.id });
    if (error) throw error;
    return json({ connectUrl: await consentAddress(clientId, state, verifier) });
  }
  return json({ error: "Choose who runs it: Docket, or your own cloud account." }, 400);
}

/**
 * The setup's organisation, made once: a second call at the same moment finds the database's one-per-setup rule in
 * its way and makes nothing. Null when another call made it first.
 */
async function makeOrganisation(client: Row, setup: Row, fields: Row): Promise<Row | null> {
  const { data: org, error } = await client.from("organisations").insert({
    ...fields, setup_id: setup.id, name: setup.organisation_name,
    admin_email: setup.email, admin_first_name: setup.first_name, admin_last_name: setup.last_name,
  }).select("*").single();
  if (error?.code === "23505") return null;
  if (error) throw error;
  await client.from("setups").update({ organisation_id: org.id }).eq("id", setup.id);
  await rememberAdmin(client, org.id, setup.email);
  return org;
}

/**
 * Supabase's consent, brought back by the app that started this setup. The consent page sent its browser to
 * docket://setup with a one-time value, so a consent link passed to someone else comes back on their PC, not here.
 */
async function setupFinish(client: Row, setup: Row, body: Row) {
  if (setup.organisation_id) return setupStatus(client, setup);
  if (typeof body.finish !== "string" || body.finish.length < 20) return json({ error: "Connect your Supabase again." }, 400);
  // Taken once: a second call with the same value finds nothing.
  const { data: taken, error: takeError } = await client.from("pending_connections").delete()
    .eq("setup_id", setup.id).eq("finish_hash", await sha256(body.finish)).not("access_token", "is", null).select("*");
  if (takeError) throw takeError;
  const pending: Row | undefined = taken?.[0];
  if (!pending) return setupStatus(client, setup);
  if (Date.now() - new Date(pending.approved_at).getTime() > 30 * 60_000) {
    return json({ error: "Allowing Docket in Supabase has run out. Connect your Supabase again." }, 400);
  }
  const { data: connection, error } = await client.from("connections").insert({
    purpose: "client", supabase_org: pending.supabase_org,
    access_token: pending.access_token, refresh_token: pending.refresh_token, expires_at: pending.expires_at,
  }).select("id").single();
  if (error) throw error;
  const org = await makeOrganisation(client, setup, { hosting: "own", connection_id: connection.id, region: setup.region });
  if (!org) await client.from("connections").delete().eq("id", connection.id);
  return setupStatus(client, { ...setup, organisation_id: org?.id ?? null });
}

async function setupStatus(client: Row, setup: Row) {
  // Found by the setup, so a call that lost the race to make it still finds the one that was made.
  const { data: org } = await client.from("organisations").select("*").eq("setup_id", setup.id).maybeSingle();
  if (!org) return json({ organisation: null });
  return json({
    organisation: {
      // Why it stopped only for an organisation on its own cloud account, where the reason is theirs to act on. A hosted
      // one's is Docket's to fix, and can name Docket's own setup.
      id: org.id, name: org.name, hosting: org.hosting, state: org.state, step: org.step,
      error: org.state === "failed" && org.hosting === "own" ? org.error : null,
      migrationsDone: org.detail?.migrationsDone ?? 0, migrationsTotal: org.detail?.migrationsTotal ?? 0,
      functionsDone: Object.keys(org.detail?.deployed ?? {}).length, functionsTotal: org.detail?.functionsTotal ?? 0,
    },
    ...(org.state === "ready" ? { server: { url: org.server_url, key: org.publishable_key } } : {}),
  });
}
