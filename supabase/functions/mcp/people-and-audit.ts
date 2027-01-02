// The people.see and audit.read tools: people, the audit log, Insights and storage use, through team and audit_administration.

import { callerTeams } from "../_shared/permissions.ts";
import { takeHeavyReadToken } from "../_shared/rate-limit.ts";
import { logAdminEvent, type AdminEventInput } from "../_shared/admin-events.ts";
import type { ToolArgs } from "../_shared/mcp-tool-args.ts";
import { auditEntry, matchPeople, type AuditLineIn, CONTENT_NOTE } from "../_shared/mcp-tool-rules.ts";
import { errorResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import { isGlobalAdmin, type TeamContext } from "../team_administration/context.ts";
import { readMembers, readOrganisationAndTeams } from "../team_administration/teams.ts";
import { loadReader, type AuditContext } from "../audit_administration/context.ts";
import { readDashboard, readItem, readLog, readPeople, readScopes } from "../audit_administration/reads.ts";
import { readStorage } from "../team_administration/storage.ts";
import { type Row, type ToolContext, json, TOO_MANY, read, isResult, searched, withEmails } from "./context.ts";

// ---------------------------------------------------------------- people

/** A team handler's context for the person, as team_administration builds it for a read. */
async function teamContext(ctx: ToolContext): Promise<TeamContext> {
  return {
    request: new Request(ctx.request.url, { method: "GET", headers: ctx.request.headers }),
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    globalAdmin: await isGlobalAdmin(ctx.serviceClient, ctx.callerId),
    payload: {},
    history: (event: Omit<AdminEventInput, "actor">) => logAdminEvent(ctx.serviceClient, { actor: ctx.callerId, ...event }),
  };
}

export async function listPeople(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const team = await teamContext(ctx);
  // The teams the Users and Teams page shows them (every team for a global admin), then each one's members.
  const body = await read(await readOrganisationAndTeams(team), "read the teams");
  if (isResult(body)) return body;
  let teams = ((body.teams ?? []) as Row[]).map((t) => ({ id: String(t.id), name: String(t.name) }));
  if (args.teamId) {
    teams = teams.filter((t) => t.id === args.teamId);
    if (teams.length === 0) return errorResult("Team not found. The person can list only the people of teams they are in.");
  }
  const people = new Map<string, { name: string; email: string; active: boolean; teams: { team: string; role: string }[] }>();
  for (const t of teams) {
    const url = new URL(ctx.request.url);
    url.searchParams.set("teamId", t.id);
    const got = await read(await readMembers(team, url), "read a team's members");
    if (isResult(got)) return got;
    for (const m of (got.members ?? []) as Row[]) {
      const id = String(m.personId);
      const person = people.get(id) ?? { name: String(m.name ?? ""), email: String(m.email ?? ""), active: m.status !== "disabled", teams: [] };
      person.teams.push({ team: t.name, role: m.role === "team_admin" ? "admin" : "member" });
      people.set(id, person);
    }
  }
  const words = args.words ? String(args.words).toLowerCase() : "";
  const found = [...people.values()]
    .filter((p) => !words || p.name.toLowerCase().includes(words) || p.email.toLowerCase().includes(words))
    .sort((a, b) => a.name.localeCompare(b.name));
  await searched(ctx, args.words ? `People: "${args.words}"` : "People");
  const offset = Number(args.offset ?? 0);
  const limit = Number(args.limit ?? 100);
  return json({ people: found.slice(offset, offset + limit), total: found.length, nextOffset: offset + limit < found.length ? offset + limit : null });
}

// ---------------------------------------------------------------- the audit log

const NO_LOG = "The person has no audit log to read. Only an auditor reads all of it, a team's admins their team's and an engagement's owners " +
  "that engagement's; nobody else reads any. A global admin chooses the auditors in Docket.";

/** An audit handler's context for the person, as audit_administration builds it, naming the app on what it logs. */
async function auditContext(ctx: ToolContext): Promise<AuditContext> {
  const teams = await callerTeams(ctx.serviceClient, ctx.callerId);
  return {
    request: new Request(ctx.request.url, { method: "GET", headers: ctx.request.headers }),
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    teams,
    reader: await loadReader(ctx.serviceClient, ctx.callerId, teams),
    payload: {},
    via: ctx.clientName || "Unknown app",
  };
}

export async function searchAuditLog(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const audit = await auditContext(ctx);
  const { reader } = audit;
  if (!reader.auditor && reader.adminTeamIds.length === 0 && reader.ownedEngagementIds.length === 0) return errorResult(NO_LOG);
  let scope: Record<string, string> | null = null;
  if (args.teamId) scope = { scope: "team", id: String(args.teamId) };
  else if (args.engagementId) scope = { scope: "project", id: String(args.engagementId) };
  else if (reader.auditor) scope = { scope: "all" };
  // Only one log to read, so that is the one.
  else if (reader.adminTeamIds.length === 1 && reader.ownedEngagementIds.length === 0) scope = { scope: "team", id: reader.adminTeamIds[0] };
  else if (reader.adminTeamIds.length === 0 && reader.ownedEngagementIds.length === 1) scope = { scope: "project", id: reader.ownedEngagementIds[0] };
  if (!scope) {
    const scopes = await read(await readScopes(audit), "read which logs the person may read");
    if (isResult(scopes)) return scopes;
    const logs = [
      ...((scopes.teams ?? []) as Row[]).map((t) => `team "${t.name}" (teamId ${t.id})`),
      ...((scopes.projects ?? []) as Row[]).map((e) => `engagement "${e.name}" of "${e.clientName}" (engagementId ${e.id})`),
    ];
    return errorResult(`The person may read only some logs, not the whole one. Give teamId or engagementId for one of: ${logs.join("; ")}.`);
  }
  const params = new URLSearchParams({ ...scope, limit: String(args.limit ?? 50) });
  if (args.who) {
    const known = await read(await readPeople(audit, params), "read who is in the log");
    if (isResult(known)) return known;
    const named = ((known.people ?? []) as Row[]).map((p) => ({ id: String(p.id), name: String(p.name) }));
    const matched = matchPeople(await withEmails(ctx, named), [String(args.who)], "the people in this log");
    if (!matched.ok) return errorResult(matched.error);
    params.set("actorIds", matched.ids.join(","));
  }
  if (args.from) params.set("from", String(args.from));
  if (args.to) params.set("to", String(args.to));
  if (args.actions) params.set("actions", (args.actions as string[]).join(","));
  if (args.kinds) params.set("kinds", (args.kinds as string[]).join(","));
  if (args.words) params.set("search", String(args.words));
  if (args.cursor) params.set("cursor", String(args.cursor));
  // A search walks the log, so it takes a token from the person's read bucket, as the page's does.
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const body = await read(await readLog(audit, params), "search the audit log");
  if (isResult(body)) return body;
  const nextCursor = typeof body.nextCursor === "string" ? body.nextCursor : null;
  return json({ entries: ((body.entries ?? []) as AuditLineIn[]).map(auditEntry), more: nextCursor !== null, nextCursor });
}

export async function getItemHistory(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const audit = await auditContext(ctx);
  const body = await read(await readItem(audit, new URLSearchParams({ kind: String(args.kind), id: String(args.id) })), "read the history");
  if (isResult(body)) return body;
  // The app doesn't log reading one item's history; an assistant's read is, as its searches are.
  await searched(ctx, `History of a ${args.kind}`);
  const entries = (body.entries ?? []) as AuditLineIn[];
  const offset = Number(args.offset ?? 0);
  const limit = Number(args.limit ?? 50);
  return json({
    entries: entries.slice(offset, offset + limit).map(auditEntry),
    total: entries.length,
    nextOffset: offset + limit < entries.length ? offset + limit : null,
  });
}

const NO_INSIGHTS = "The person can't read Insights. Only an auditor reads them for everything, and a team's admins for their team. " +
  "A global admin chooses the auditors in Docket.";

export async function getInsights(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const audit = await auditContext(ctx);
  const { reader } = audit;
  if (!reader.auditor && reader.adminTeamIds.length === 0) return errorResult(NO_INSIGHTS);
  let scope: Record<string, string> | null = null;
  if (args.teamId) scope = { scope: "team", id: String(args.teamId) };
  else if (reader.auditor) scope = { scope: "all" };
  else if (reader.adminTeamIds.length === 1) scope = { scope: "team", id: reader.adminTeamIds[0] };
  if (!scope) {
    const scopes = await read(await readScopes(audit), "read which teams the person may read");
    if (isResult(scopes)) return scopes;
    const teams = ((scopes.teams ?? []) as Row[]).map((t) => `"${t.name}" (teamId ${t.id})`);
    return errorResult(`The person reads Insights only for some teams. Give teamId for one of: ${teams.join("; ")}.`);
  }
  const params = new URLSearchParams(scope);
  if (args.days) params.set("days", String(args.days));
  if (args.from) {
    params.set("start", String(args.from));
    params.set("end", String(args.to));
  }
  if (args.clientId) params.set("client", String(args.clientId));
  if (args.personId) params.set("person", String(args.personId));
  // It walks the log, as a search does, so it takes the same token the page's does.
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  // readDashboard writes its own line to the log, naming the app.
  const body = await read(await readDashboard(audit, params), "read Insights");
  if (isResult(body)) return body;
  return json({ note: CONTENT_NOTE, ...body });
}

export async function getStorageUse(ctx: ToolContext): Promise<ToolResult> {
  const body = await read(await readStorage(await teamContext(ctx)), "read the storage use");
  if (isResult(body)) return body;
  await searched(ctx, "Storage use");
  return json(body);
}
