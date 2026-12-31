// Each step of building an organisation's server. A step answers "next" when it is done, "again" when it
// has more to do and time is left, and "wait" when Supabase isn't ready for it yet.
import { ownUrl, randomToken, sha256 } from "../_shared/base.ts";
import { accessToken, api, deployFunction, runSql } from "../_shared/supabase-api.ts";
import { changedFunctions, HOSTED_GB_PER_PERSON, pendingMigrations, sqlText, type Step } from "../_shared/rules.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

/** One server release, as scripts/server-release.mjs bundles it. */
export interface Release {
  version: string;
  migrations: { version: string; name: string; sql: string }[];
  functions: { slug: string; verifyJwt: boolean; hash: string; files: { rel: string; text: string }[] }[];
  // The live project's auth settings that every server shares; the address and SMTP login are each project's own.
  auth: Record<string, unknown>;
}

export interface StepResult {
  outcome: "next" | "again" | "wait";
  fields?: Row;
  detail?: Row;
}

export async function runStep(client: Row, org: Row & { step: Step }, release: Release, deadline: number): Promise<StepResult> {
  const token = await accessToken(client, org.connection_id);
  const ref: string = org.project_ref;
  switch (org.step) {
    case "project": {
      if (ref) return { outcome: "next" };
      const { data: connection } = await client.from("connections").select("supabase_org").eq("id", org.connection_id).single();
      // Nobody needs the database password: everything goes through the Management API.
      const project = await api<Row>(token, "POST", "/v1/projects", {
        name: `Docket ${org.name}`.slice(0, 60), organization_slug: connection.supabase_org, db_pass: randomToken(32), region: org.region,
      });
      return { outcome: "next", fields: { project_ref: project.id ?? project.ref } };
    }

    case "wait": {
      const project = await api<Row>(token, "GET", `/v1/projects/${ref}`);
      return { outcome: project.status === "ACTIVE_HEALTHY" ? "next" : "wait" };
    }

    case "keys": {
      let keys = await api<Row[]>(token, "GET", `/v1/projects/${ref}/api-keys?reveal=true`);
      if (!keys.some((k) => k.type === "publishable")) {
        await api(token, "POST", `/v1/projects/${ref}/api-keys`, { type: "publishable", name: "default" });
        await api(token, "POST", `/v1/projects/${ref}/api-keys?reveal=true`, { type: "secret", name: "default", secret_jwt_template: { role: "service_role" } });
        keys = await api<Row[]>(token, "GET", `/v1/projects/${ref}/api-keys?reveal=true`);
      }
      const publishable = keys.find((k) => k.type === "publishable")?.api_key;
      if (!publishable) throw new Error("The project has no publishable key.");
      return { outcome: "next", fields: { server_url: `https://${ref}.supabase.co`, publishable_key: publishable } };
    }

    case "migrations": {
      await runSql(token, ref, `
        create schema if not exists supabase_migrations;
        create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`);
      const applied = (await runSql<{ version: string }[]>(token, ref, "select version from supabase_migrations.schema_migrations")).map((r) => r.version);
      const pending = pendingMigrations(applied, release.migrations);
      let done = 0;
      for (const m of pending) {
        if (Date.now() > deadline) break;
        // Each migration and its record in one transaction, as they are applied by hand on the live project.
        await runSql(token, ref, `begin;\n${m.sql}\n;\ninsert into supabase_migrations.schema_migrations (version, name) values (${sqlText(m.version)}, ${sqlText(m.name)});\ncommit;`);
        done++;
      }
      const detail = { ...org.detail, migrationsTotal: release.migrations.length, migrationsDone: release.migrations.length - pending.length + done };
      return { outcome: done === pending.length ? "next" : "again", detail };
    }

    case "secrets": {
      // The database's scheduled jobs call the server's own functions with this.
      const cronSecret = randomToken(32);
      // And the server tells the directory who it invites with this, so the app finds it from their address.
      const directorySecret = randomToken(32);
      await api(token, "POST", `/v1/projects/${ref}/secrets`, [
        { name: "CRON_SECRET", value: cronSecret },
        { name: "DIRECTORY_URL", value: ownUrl() },
        { name: "DIRECTORY_SECRET", value: directorySecret },
        { name: "DOCKET_ORGANISATION_ID", value: org.id },
      ]);
      await runSql(token, ref, `
        delete from vault.secrets where name in ('project_url', 'cron_secret');
        select vault.create_secret(${sqlText(`https://${ref}.supabase.co`)}, 'project_url');
        select vault.create_secret(${sqlText(cronSecret)}, 'cron_secret');`);
      return { outcome: "next", fields: { server_secret_hash: await sha256(directorySecret) } };
    }

    case "auth": {
      const env = (name: string) => Deno.env.get(name) ?? "";
      // Docket's mail login goes only to servers in Docket's own Supabase. A client running theirs owns the project
      // and could read it there, so their server sends with the mail settings they give it in their Supabase.
      const smtp = org.hosting === "docket"
        ? {
          smtp_host: env("SMTP_HOST"), smtp_port: env("SMTP_PORT"), smtp_user: env("SMTP_USER"), smtp_pass: env("SMTP_PASS"),
          smtp_admin_email: env("SMTP_ADMIN_EMAIL"), smtp_sender_name: env("SMTP_SENDER_NAME") || "Docket",
        }
        : {};
      await api(token, "PATCH", `/v1/projects/${ref}/config/auth`, {
        ...release.auth,
        site_url: `https://${ref}.supabase.co/functions/v1`,
        ...smtp,
      });
      return { outcome: "next" };
    }

    case "functions": {
      const deployed: Record<string, string> = { ...(org.detail?.deployed ?? {}) };
      const changed = changedFunctions(deployed, release.functions);
      for (const f of changed) {
        if (Date.now() > deadline) break;
        await deployFunction(token, ref, f.slug, f.files, f.verifyJwt);
        deployed[f.slug] = f.hash;
      }
      const detail = { ...org.detail, deployed, functionsTotal: release.functions.length };
      return { outcome: changedFunctions(deployed, release.functions).length ? "again" : "next", detail };
    }

    case "organisation": {
      // The migrations make the one organisation row; it takes the client's name. One Docket hosts starts with its
      // allowance and empties its Recycle Bin after 30 days, as what is in the bin is stored and paid for.
      await runSql(token, ref, org.hosting === "docket"
        ? `update public.organisations set name = ${sqlText(org.name)}, bin_retention_days = 30, storage_per_person_gb = ${HOSTED_GB_PER_PERSON};`
        : `update public.organisations set name = ${sqlText(org.name)};`);
      return { outcome: "next" };
    }

    case "admin": {
      const keys = await api<Row[]>(token, "GET", `/v1/projects/${ref}/api-keys?reveal=true`);
      // The legacy service key is a token and goes in both headers; a new secret key goes in apikey alone.
      const legacy = keys.find((k) => k.name === "service_role")?.api_key;
      const secret = legacy ?? keys.find((k) => k.type === "secret")?.api_key;
      if (!secret) throw new Error("The project has no secret key.");
      // The first administrator is invited as anyone else is, and accepts with the code in the email.
      const res = await fetch(`https://${ref}.supabase.co/auth/v1/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: secret, ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}) },
        body: JSON.stringify({ email: org.admin_email, data: { first_name: org.admin_first_name, last_name: org.admin_last_name } }),
      });
      if (!res.ok && res.status !== 422) throw new Error(`invite: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      // Found by email, so a second try after the invitation went out finds the same login.
      const saved = await runSql<{ saved: boolean }[]>(token, ref, `
        select public.save_person(
          (select id from auth.users where lower(email) = lower(${sqlText(org.admin_email)})),
          jsonb_build_object('first_name', ${sqlText(org.admin_first_name ?? "")}, 'last_name', ${sqlText(org.admin_last_name ?? "")}),
          array[(select id from public.access_roles where name = 'Administrator' and is_system)],
          null) as saved;`);
      if (saved[0]?.saved !== true) throw new Error("The first administrator has no profile yet.");
      return { outcome: "next" };
    }
  }
}
