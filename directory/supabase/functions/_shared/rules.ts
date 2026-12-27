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

/** Where the proof goes in DNS, and what it says. */
export function txtRecord(domain: string, token: string) {
  return { name: `_docket.${domain}`, value: `docket-verify=${token}` };
}

/** Whether DNS answered with the proof. A TXT answer comes quoted, and a long one in several quoted parts. */
export function txtProves(answers: string[], token: string): boolean {
  return answers.some((a) => a.replace(/"\s*"/g, "").replace(/"/g, "").trim() === `docket-verify=${token}`);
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

/** A global admin is anyone with Users & Access Roles write at All, as the server has it. */
export function isGlobalAdmin(permissions: unknown): boolean {
  return Array.isArray(permissions) && permissions.some((p) =>
    p && typeof p === "object" && (p as { entity?: unknown }).entity === "Users & Access Roles" && (p as { writeLevel?: unknown }).writeLevel === 2);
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
