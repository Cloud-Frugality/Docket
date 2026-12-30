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
  "eu-central-1": "Frankfurt",
  "us-east-1": "North Virginia",
  "us-west-1": "North California",
  "ca-central-1": "Canada",
  "ap-southeast-2": "Sydney",
  "ap-southeast-1": "Singapore",
  "ap-south-1": "Mumbai",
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
