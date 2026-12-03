import { createClient } from "https://esm.sh/@supabase/supabase-js@2.111.0";
import { getEnvVars } from "../_shared/env.ts";
import { cronAuthorized } from "../_shared/cron-auth.ts";
import { loadOrgLocale } from "../_shared/organisation-locale.ts";
import { byPerson, dailyCut, digestEmail, type DigestRow } from "../_shared/alerts.ts";
import type { ServiceClient } from "../_shared/service-client.ts";

// The most people one run emails for each timing; the rest go next run, five minutes later.
const MAX_PEOPLE = 200;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Sends one email through Resend. True when it was taken. */
async function send(apiKey: string, from: string, to: string, email: { subject: string; html: string; text: string }): Promise<boolean> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: email.subject, html: email.html, text: email.text }),
  });
  if (!response.ok) console.error("alert email refused", response.status, (await response.text()).slice(0, 300));
  return response.ok;
}

/**
 * Sends the alerts that are waiting, every five minutes, called by the database's scheduler and nobody else
 * (let in by CRON_SECRET, deployed without the gateway's JWT check, as bin_sweep). Right-away alerts go up to
 * now; the daily summaries once the day's hour has come in the organisation's zone. A person's alerts are
 * marked sent only once their email is taken, so a failed send is tried again next run. Mail goes through
 * Resend: RESEND_API_KEY, and ALERT_FROM as the sender ("Docket <alerts@example.com>"). Without them nothing
 * is sent and nothing marked, and alert_digest never looks back more than two days.
 */
Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!cronAuthorized(request.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) {
    return json({ error: "Not authorised." }, 401);
  }
  const env = getEnvVars();
  if ("error" in env) return json({ error: env.error }, env.status);
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("ALERT_FROM") ?? "";
  if (!apiKey || !from) {
    console.log("alerts not sent: RESEND_API_KEY or ALERT_FROM is not set");
    return json({ sent: 0, configured: false });
  }
  const serviceClient = createClient(env.supabaseUrl, env.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  }) as ServiceClient;
  const { timeZone } = await loadOrgLocale(serviceClient);
  const now = new Date();
  const runs: { timing: string; until: Date }[] = [
    { timing: "now", until: now },
    { timing: "daily", until: dailyCut(now, timeZone) },
  ];
  const sent: Record<string, number> = {};
  for (const { timing, until } of runs) {
    const { data, error } = await serviceClient.rpc("alert_digest", { p_timing: timing, p_until: until.toISOString() });
    if (error) {
      console.error("alert digest", timing, error.message);
      continue;
    }
    const people = [...byPerson((data ?? []) as DigestRow[])].slice(0, MAX_PEOPLE);
    const done: string[] = [];
    for (const [person, rows] of people) {
      try {
        if (await send(apiKey, from, rows[0].email, digestEmail(rows, timing, timeZone))) done.push(person);
      } catch (sendError) {
        console.error("alert email failed", sendError);
      }
    }
    if (done.length > 0) {
      const { error: markError } = await serviceClient.rpc("alert_sent", { p_people: done, p_timing: timing, p_until: until.toISOString() });
      if (markError) console.error("alert mark sent", timing, markError.message);
    }
    sent[timing] = done.length;
  }
  console.log("alerts sent", sent);
  return json({ sent, configured: true });
});
