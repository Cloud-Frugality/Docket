// Builds each new organisation's server, a step at a time, and brings every organisation whose upgrades
// are automatic to the latest server release. Called every minute by the directory's scheduler while
// there is work (provisioning_due), and by nobody else: deployed with --no-verify-jwt, let in by CRON_SECRET.
//
// A run works for about 40 seconds. Waiting on Supabase (a new project starting) moves on to the next
// organisation; anything that throws is tried again next minute, and a setup that fails MAX_ATTEMPTS
// times in a row at one step is marked failed for someone to look at.
import { cronAuthorized, db, json } from "../_shared/base.ts";
import { isOff, MAX_ATTEMPTS, stepAfter, type Step } from "../_shared/rules.ts";
import { accessToken, runSql } from "../_shared/supabase-api.ts";
import { type Release, runStep } from "./steps.ts";

const BUDGET_MS = 40_000;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!cronAuthorized(request.headers.get("x-cron-secret"))) return json({ error: "Not authorised." }, 401);
  const client = db();
  // Switching off or on comes first: it is quick, and it matters most. The work's own time starts after it.
  const told = await pushSuspensions(client);
  const deadline = Date.now() + BUDGET_MS;

  const { data: latest } = await client.from("server_releases").select("*").order("version", { ascending: false }).limit(1).maybeSingle();
  if (!latest) return json({ message: "No server release yet." });
  let release: Release | null = null;
  const load = async () => {
    if (release) return release;
    const { data, error } = await client.storage.from("server-releases").download(latest.path);
    if (error) throw error;
    release = JSON.parse(await data.text()) as Release;
    return release;
  };

  const seen = new Set<string>();
  const worked: string[] = [];
  while (Date.now() < deadline) {
    const org = await nextOrganisation(client, latest.version, seen);
    if (!org) break;
    seen.add(org.id);
    worked.push(`${org.name}: ${await advance(client, org, await load(), deadline)}`);
  }
  return json({ told, worked });
});

/**
 * Tells each server Docket can reach whether it is switched off, where that has changed since it was last told.
 * All at once, each held to a few seconds, so a server that won't answer (a client's own can be made to hang)
 * holds up nobody else.
 */
async function pushSuspensions(client: Row): Promise<string[]> {
  const { data } = await client.from("organisations").select("*").eq("state", "ready").not("connection_id", "is", null);
  const now = new Date();
  const due = (data ?? []).filter((org: Row) => org.suspension_pushed !== isOff(org, now));
  const told = await Promise.all(due.map(async (org: Row) => {
    const off = isOff(org, now);
    try {
      const token = await accessToken(client, org.connection_id);
      await runSql(token, org.project_ref, `
        begin;
        set local statement_timeout = '5s';
        set local lock_timeout = '5s';
        update public.organisations set suspended_at = ${off ? "coalesce(suspended_at, now())" : "null"};
        commit;`, 15_000);
      await client.from("organisations").update({ suspension_pushed: off }).eq("id", org.id);
      return `${org.name}: ${off ? "off" : "on"}`;
    } catch (err) {
      // A server not yet on the release with suspended_at, or a connection the client has taken away: tried again next minute.
      console.error(org.name, "suspension", err instanceof Error ? err.message : String(err));
      return null;
    }
  }));
  return told.filter((t): t is string => t !== null);
}

async function nextOrganisation(client: Row, version: string, seen: Set<string>): Promise<Row | null> {
  const skip = `(${[...seen].join(",") || "00000000-0000-0000-0000-000000000000"})`;
  const { data: building } = await client.from("organisations").select("*").in("state", ["waiting", "setting_up"])
    .not("id", "in", skip).order("updated_at").limit(1);
  if (building?.length) return building[0];
  const { data: behind } = await client.from("organisations").select("*").eq("state", "ready").eq("upgrades", "auto")
    .or(`server_version.is.null,server_version.neq.${version}`).not("id", "in", skip).order("updated_at").limit(1);
  return behind?.[0] ?? null;
}

/** Runs one organisation's steps until it is done, must wait, fails or the time is up. */
async function advance(client: Row, org: Row, release: Release, deadline: number): Promise<string> {
  const upgrading = org.state === "ready";
  let step: Step = org.step ?? (upgrading ? "migrations" : "project");
  let detail: Row = { ...(org.detail ?? {}) };
  const save = (fields: Row) => client.from("organisations").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", org.id);
  if (org.state === "waiting") await save({ state: "setting_up", step });

  while (Date.now() < deadline) {
    let outcome: "next" | "again" | "wait";
    try {
      const result = await runStep(client, { ...org, step, detail }, release, deadline);
      outcome = result.outcome;
      if (result.fields) Object.assign(org, result.fields);
      detail = result.detail ?? detail;
      await save({ ...(result.fields ?? {}), detail, step, attempts: 0, error: null });
    } catch (err) {
      const attempts = (org.attempts ?? 0) + 1;
      const message = err instanceof Error ? err.message : String(err);
      console.error(org.name, step, message);
      // An upgrade that keeps failing leaves the organisation working on the release it had.
      const giveUp = attempts >= MAX_ATTEMPTS && !upgrading;
      await save({ attempts, error: `${step}: ${message}`.slice(0, 2000), ...(giveUp ? { state: "failed" } : {}) });
      return giveUp ? `failed at ${step}` : `error at ${step}, will try again`;
    }
    if (outcome === "wait") return `waiting at ${step}`;
    if (outcome === "again") continue;
    const next = stepAfter(step, upgrading);
    if (next) {
      step = next;
      await save({ step });
      continue;
    }
    await save({ state: "ready", step: null, server_version: release.version, detail: { ...detail, upgradedFrom: undefined } });
    return upgrading ? `upgraded to ${release.version}` : "ready";
  }
  return `paused at ${step}`;
}
