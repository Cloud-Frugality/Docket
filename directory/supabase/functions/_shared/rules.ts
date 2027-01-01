// The directory's rules, free of imports so the tests run them as they are.

// Anyone can make an address at these, so none of them can prove who someone works for.
const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "live.co.uk", "msn.com",
  "yahoo.com", "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com",
  "pm.me", "gmx.com", "gmx.net", "gmx.de", "web.de", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "qq.com",
  "163.com", "126.com", "hey.com", "fastmail.com", "tutanota.com", "tuta.io", "mail.ru", "inbox.com", "btinternet.com",
]);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** A domain as typed (an address, a link, capitals, a trailing dot), cleaned, or null when it isn't one. */
export function cleanDomain(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let d = input.trim().toLowerCase();
  if (d.includes("@")) d = d.slice(d.lastIndexOf("@") + 1);
  d = d.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (d.length > 253 || !d.includes(".")) return null;
  const labels = d.split(".");
  if (!labels.every((l) => LABEL.test(l))) return null;
  // The last part is a name, never a number, so an IP address isn't taken for a domain.
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  return d;
}

/** The domain of a work email, or null when the email isn't one. */
export function domainOf(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const e = email.trim();
  const at = e.indexOf("@");
  if (at < 1 || at !== e.lastIndexOf("@") || /\s/.test(e)) return null;
  return cleanDomain(e.slice(at + 1));
}

export function cleanEmail(email: unknown): string | null {
  return domainOf(email) && typeof email === "string" ? email.trim().toLowerCase() : null;
}

export const isPublicDomain = (domain: string) => PUBLIC_DOMAINS.has(domain);

/** The addresses a server sends (invited or removed), cleaned, or null when they aren't a list of at most 50. */
export function cleanAddresses(input: unknown): string[] | null {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 50) return null;
  const clean = input.map(cleanEmail);
  return clean.every((e) => e !== null) ? [...new Set(clean as string[])] : null;
}

// Codes are read off an email or a call, so nothing that looks like something else.
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A setup code from random bytes: three groups of four, as XXXX-XXXX-XXXX. */
export function setupCode(bytes: Uint8Array): string {
  const chars = [...bytes.slice(0, 12)].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((g) => g.join("")).join("-");
}

/** A setup code as typed: spaces, dashes and small letters don't matter. */
export function normaliseCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== 12 || [...c].some((ch) => !CODE_LETTERS.includes(ch))) return null;
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

/** A name someone typed, or null when it is empty or too long. */
export function cleanName(input: unknown, max = 120): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().replace(/\s+/g, " ");
  return s && s.length <= max && ![...s].some((c) => c.charCodeAt(0) < 32) ? s : null;
}

/**
 * A person's first or last name: letters in any language, with spaces, hyphens and apostrophes between them
 * (Anne-Marie, O'Brien, Mary Jo), never digits or other marks; null otherwise.
 */
export function personName(input: unknown, max = 60): string | null {
  const s = cleanName(input, max);
  return s && /^\p{L}[\p{L}\p{M}]*(?:[ '’-]\p{L}[\p{L}\p{M}]*)*$/u.test(s) ? s : null;
}

// Where Docket offers to keep a new organisation, as Supabase names the regions.
export const REGIONS: Record<string, string> = {
  "eu-west-1": "Ireland",
  "eu-west-2": "London",
  "eu-west-3": "Paris",
  "eu-central-1": "Frankfurt",
  "eu-central-2": "Zurich",
  "eu-north-1": "Stockholm",
  "us-east-1": "North Virginia",
  "us-east-2": "Ohio",
  "us-west-1": "North California",
  "us-west-2": "Oregon",
  "ca-central-1": "Canada",
  "ap-southeast-2": "Sydney",
  "ap-southeast-1": "Singapore",
  "ap-south-1": "Mumbai",
  "ap-northeast-1": "Tokyo",
  "ap-northeast-2": "Seoul",
  "sa-east-1": "São Paulo",
};

// What building a new organisation's server takes, in order. An upgrade runs only migrations and functions.
export const SETUP_STEPS = ["project", "wait", "keys", "migrations", "secrets", "auth", "functions", "organisation", "admin"] as const;
export const UPGRADE_STEPS = ["migrations", "functions"] as const;
export type Step = (typeof SETUP_STEPS)[number];

export function stepAfter(step: Step, upgrading: boolean): Step | null {
  const steps: readonly Step[] = upgrading ? UPGRADE_STEPS : SETUP_STEPS;
  const i = steps.indexOf(step);
  return i >= 0 && i + 1 < steps.length ? steps[i + 1] : null;
}

/** The migrations a project hasn't run yet, oldest first. */
export function pendingMigrations<T extends { version: string }>(applied: string[], all: T[]): T[] {
  const done = new Set(applied);
  return all.filter((m) => !done.has(m.version)).sort((a, b) => a.version.localeCompare(b.version));
}

/** The functions whose files changed since they were last deployed there, by a hash of their files. */
export function changedFunctions<T extends { slug: string; hash: string }>(deployed: Record<string, string>, release: T[]): T[] {
  return release.filter((f) => deployed[f.slug] !== f.hash);
}

// An upgrade applies a release's migrations, then deploys its functions, so for a moment (or longer, if the
// functions step fails) a server runs the new database under the old functions. A migration that drops or renames
// what they use, or tightens a column, breaks them meanwhile.
const BREAKING = /\b(drop\s+(table|column|function|view|type|schema)|rename\s+(column\s+\S+\s+)?to|alter\s+column\s+\S+\s+(set\s+not\s+null|type|set\s+data\s+type))\b/i;

/** The lines of a migration that can break the release before it, as written (comments left out). */
export function breakingStatements(sql: string): string[] {
  return sql.split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, "").trim())
    .filter((line) => BREAKING.test(line))
    .map((line) => (line.length > 120 ? line.slice(0, 119) + "\u2026" : line));
}

/** A release's version is when it was made, so the newest sorts last. */
export function releaseVersion(at: Date): string {
  return at.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

/** Text put into SQL as a literal. Only names Docket was given pass through here, and never as code. */
export function sqlText(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

// After this many failures in a row at one step, a setup stops and waits for someone to look.
export const MAX_ATTEMPTS = 5;

// An upgrade that keeps failing is tried every minute MAX_ATTEMPTS times, then once an hour, while the
// organisation goes on working on the release it had. Docket Admin shows it, and Retry tries it at once.
export const UPGRADE_RETRY_MS = 3600_000;

/** Whether an upgrade that has failed `attempts` times in a row, the last at `lastTried`, is due another try. */
export function upgradeDue(attempts: number, lastTried: string, now: Date): boolean {
  return attempts < MAX_ATTEMPTS || now.getTime() - Date.parse(lastTried) >= UPGRADE_RETRY_MS;
}

// A connection whose refresh Supabase refuses has been taken away: the client removed Docket's app from their
// Supabase organisation, or the grant ended. It is asked again at most once an hour; a refresh that works brings it back.
export const LOST_RETRY_MS = 3600_000;

/** Whether Supabase's answer to a refresh says the grant is gone, not that Supabase is having trouble. */
export const refreshRefused = (status: number) => status === 400 || status === 401;

/** Whether a lost connection, last tried at `triedAt`, may be tried again. */
export function lostTryDue(triedAt: string | null, now: Date): boolean {
  return triedAt === null || now.getTime() - Date.parse(triedAt) >= LOST_RETRY_MS;
}

// A reconnect link Docket Admin gives an organisation on its own Supabase works this long.
export const RECONNECT_DAYS = 7;

// ---- Switching an organisation off ----

export const SUSPENDED = { error: "Docket is switched off for your organisation. Contact Docket to switch it on again.", code: "organisation_suspended" };

/** Off now: suspended by Docket, or past the end of what it has paid for. As organisation_off has it. */
export function isOff(org: { suspended_at?: string | null; licensed_until?: string | null }, now: Date): boolean {
  return !!org.suspended_at || (!!org.licensed_until && new Date(org.licensed_until) < now);
}

// How long the app goes on a licence without reaching the directory.
export const LICENCE_DAYS = 14;

/**
 * What the directory signs for the app: whether the organisation is on, and until when the app may go on
 * without asking again (14 days, or its end date if sooner). The app checks it with Docket's public key.
 */
export function licencePayload(organisationId: string, on: boolean, licensedUntil: string | null, now: Date): string {
  let until = new Date(now.getTime() + LICENCE_DAYS * 86400_000);
  if (licensedUntil && new Date(licensedUntil) < until) until = new Date(licensedUntil);
  if (!on) until = now;
  return JSON.stringify({ organisation: organisationId, on, until: until.toISOString(), issued: now.toISOString() });
}

// ---- Docket's owners ----

/** How far a token's holder has signed in ("aal1", "aal2"), read from the token itself once Auth has accepted it. */
export function aalOf(token: string): string | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const text = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const aal = JSON.parse(text)?.aal;
    return typeof aal === "string" ? aal : null;
  } catch {
    return null;
  }
}

/** A day an organisation is paid for to, as YYYY-MM-DD, to the end of that day UTC; null for none, undefined when it isn't one. */
export function paidUntil(day: unknown): string | null | undefined {
  if (day === null || day === "") return null;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const at = new Date(`${day}T23:59:59Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day ? undefined : at.toISOString();
}

// ---- Counting public calls ----

/**
 * The address a call came from, to count it by. Supabase sits behind Cloudflare, which sets CF-Connecting-IP itself;
 * X-Forwarded-For keeps whatever the caller wrote at its front, so only its last entry, added by the edge, counts.
 */
export function callerAddress(headers: { get(name: string): string | null }): string {
  const cloudflare = headers.get("cf-connecting-ip")?.trim();
  const forwarded = headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const address = cloudflare || forwarded[forwarded.length - 1];
  return address ? countedAs(address) : "unknown";
}

/**
 * An IPv6 caller is counted by its /64, as one line is usually given a whole /64 to pick addresses from, and a new
 * address each time would otherwise be a new count. An IPv4 address, and one written inside IPv6, counts as itself.
 */
export function countedAs(address: string): string {
  const a = address.toLowerCase().replace(/%.*$/, "");
  if (!a.includes(":")) return a;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return mapped[1];
  const [head, tail] = a.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = tail === undefined ? front : [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":") + "::/64";
}

/**
 * The wider block an IPv6 caller's /64 sits in, its /48, or null for IPv4. A tunnel broker hands out a whole /48
 * for nothing, so counting by /64 alone gave one person 65,536 counts.
 */
export function widerBlock(counted: string): string | null {
  if (!counted.endsWith("::/64")) return null;
  return counted.slice(0, -"::/64".length).split(":").slice(0, 3).join(":") + "::/48";
}

/** Misses an hour before lookups stop for the rest of it: from one /64 or IPv4 address, one /48, and for one domain. */
export const MISSES_AN_HOUR = { address: 20, block: 60, domain: 200 } as const;

/**
 * The counts a lookup's misses go against, each with its limit. A list of guessed addresses is stopped by
 * where it comes from (the address, and for IPv6 its /48 too) and, wherever it comes from, by the company it
 * guesses at (marked `domain`; see lookupRefused for what its limit stops).
 */
export function missCounts(counted: string, email: string): { key: string; limit: number; domain?: true }[] {
  const counts: { key: string; limit: number; domain?: true }[] = [{ key: `lookup_miss:${counted}`, limit: MISSES_AN_HOUR.address }];
  const block = widerBlock(counted);
  if (block) counts.push({ key: `lookup_miss:${block}`, limit: MISSES_AN_HOUR.block });
  const domain = domainOf(email);
  if (domain) counts.push({ key: `lookup_miss_domain:${domain}`, limit: MISSES_AN_HOUR.domain, domain: true });
  return counts;
}

/**
 * What a lookup gets. From an address (or /48) over its limit: refused. At a domain over its limit: a code emailed
 * to the address first, and the same answer whether it is invited or not. Refusing there let 200 made-up addresses
 * lock a company's staff out; answering callers who hadn't missed let a pool of fresh addresses keep guessing who
 * works there. A code only the address's owner can read does neither.
 */
export function lookupStep(sourceOver: boolean, domainOver: boolean): "refuse" | "code" | "answer" {
  return sourceOver ? "refuse" : domainOver ? "code" : "answer";
}

/**
 * Emailed codes: so many asked for an hour from one address (or /64), so many sent an hour to one address, and so
 * many tries a day at one address's code, wherever they come from.
 */
export const EMAIL_CODES = { askedAnHour: 20, sentAnHour: 3, triesADay: 10 } as const;

// Storage. Docket gives each person on a server it hosts this many gigabytes, pooled across the organisation.
// A server on the client's own Supabase gets none: its storage is the client's to pay for.
export const HOSTED_GB_PER_PERSON = 100;
const GB = 1_000_000_000;
const BLOCK_GB = 100;

/** Whether a server's use is due to be read: once a UTC day, after its nightly count (01:15) has run. */
export function usageDue(readOn: string | null, now: Date): boolean {
  const today = now.toISOString().slice(0, 10);
  return now.getUTCHours() >= 3 && (readOn === null || readOn < today);
}

/** Docket's adjustments that count on `day` (YYYY-MM-DD), added up in gigabytes. */
export function adjustmentGb(adjustments: { gb: number; ends_on: string | null; ended_at: string | null }[], day: string): number {
  return adjustments.filter((a) => a.ended_at === null && (a.ends_on === null || a.ends_on >= day)).reduce((sum, a) => sum + a.gb, 0);
}

/** A month as YYYY-MM, or null. */
export function cleanMonth(input: unknown): string | null {
  return typeof input === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(input) ? input : null;
}

export interface UsageDay {
  day: string;
  stored_bytes: number;
  allowance_bytes: number | null;
  extra_on: boolean;
  extra_max_gb: number;
  download_bytes: number;
}

/**
 * What a month comes to for billing: the stored bytes over the allowance each day, never more than the extra
 * storage the organisation's admins agreed to, averaged over the days counted and rounded up to whole 100 GB
 * blocks. Over the allowance without extra storage on is shown, not billed.
 */
export function statement(days: UsageDay[], month: string) {
  const counted = days.filter((d) => d.day.startsWith(month));
  const average = (values: number[]) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);
  const over = (d: UsageDay) => (d.allowance_bytes === null ? 0 : Math.max(0, d.stored_bytes - d.allowance_bytes));
  const billed = average(counted.map((d) => (d.extra_on ? Math.min(over(d), d.extra_max_gb * GB) : 0)));
  return {
    month,
    days: counted.length,
    storedBytes: Math.round(average(counted.map((d) => d.stored_bytes))),
    allowanceBytes: counted.some((d) => d.allowance_bytes !== null) ? Math.round(average(counted.map((d) => d.allowance_bytes ?? 0))) : null,
    extraBytes: Math.round(billed),
    blocks: Math.ceil(billed / (BLOCK_GB * GB)),
    unbilledOverBytes: Math.round(average(counted.map((d) => (d.extra_on ? 0 : over(d))))),
    downloadBytes: counted.reduce((sum, d) => sum + d.download_bytes, 0),
  };
}
