import { describe, expect, it } from "vitest";
import {
  aalOf, callerAddress, changedFunctions, countedAs, cleanAddresses, cleanDomain, cleanEmail, cleanName, domainOf, isOff, isPublicDomain, licencePayload, missCounts, lookupStep, EMAIL_CODES, MISSES_AN_HOUR, normaliseCode, personName, widerBlock,
  paidUntil, pendingMigrations, releaseVersion, setupCode, sqlText, stepAfter, usageDue, adjustmentGb, cleanMonth, statement,
  upgradeDue, refreshRefused, lostTryDue, MAX_ATTEMPTS, breakingStatements, REGIONS,
} from "../../directory/supabase/functions/_shared/rules.ts";

describe("cleanDomain", () => {
  it("takes a domain however it was typed", () => {
    expect(cleanDomain(" Global.NTT. ")).toBe("global.ntt");
    expect(cleanDomain("https://nttdata.com/about")).toBe("nttdata.com");
    expect(cleanDomain("someone@uk.example.co.uk")).toBe("uk.example.co.uk");
  });

  it("refuses what isn't a domain", () => {
    expect(cleanDomain("localhost")).toBeNull();
    expect(cleanDomain("10.0.0.1")).toBeNull();
    expect(cleanDomain("-bad.com")).toBeNull();
    expect(cleanDomain("a..com")).toBeNull();
    expect(cleanDomain(42)).toBeNull();
  });
});

describe("domainOf and cleanEmail", () => {
  it("reads a work address", () => {
    expect(domainOf("Ben.Okafor@Example.com")).toBe("example.com");
    expect(cleanEmail(" Ben.Okafor@Example.com ")).toBe("ben.okafor@example.com");
  });

  it("refuses an address that isn't one", () => {
    expect(domainOf("ben@")).toBeNull();
    expect(domainOf("@example.com")).toBeNull();
    expect(domainOf("a@b@example.com")).toBeNull();
    expect(domainOf("ben okafor@example.com")).toBeNull();
    expect(cleanEmail("nope")).toBeNull();
  });

  it("knows the public mail services", () => {
    expect(isPublicDomain("gmail.com")).toBe(true);
    expect(isPublicDomain("example.com")).toBe(false);
  });
});

describe("cleanAddresses", () => {
  it("takes the addresses a server sends, cleaned and once each", () => {
    expect(cleanAddresses([" Ben.Okafor@Example.com", "ben.okafor@example.com", "amy@example.com"])).toEqual(["ben.okafor@example.com", "amy@example.com"]);
    expect(cleanAddresses(undefined)).toEqual([]);
    expect(cleanAddresses([])).toEqual([]);
  });

  it("refuses anything that isn't a short list of addresses", () => {
    expect(cleanAddresses(["ben@example.com", "not an address"])).toBeNull();
    expect(cleanAddresses("ben@example.com")).toBeNull();
    expect(cleanAddresses(Array.from({ length: 51 }, (_, i) => `p${i}@example.com`))).toBeNull();
  });
});

describe("setup codes", () => {
  it("are three groups of four from letters that can't be misread", () => {
    const code = setupCode(new Uint8Array(12).map((_, i) => i * 21));
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  });

  it("are read however they were typed", () => {
    expect(normaliseCode("abcd efgh jkmn")).toBe("ABCD-EFGH-JKMN");
    expect(normaliseCode("ABCD-EFGH-JKMN")).toBe("ABCD-EFGH-JKMN");
    expect(normaliseCode("ABCD-EFGH-JKM0")).toBeNull();
    expect(normaliseCode("ABCD-EFGH")).toBeNull();
  });
});

describe("cleanName", () => {
  it("trims and folds spaces", () => {
    expect(cleanName("  Meridian   Bank ")).toBe("Meridian Bank");
  });

  it("refuses empty, long and control characters", () => {
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("x".repeat(121))).toBeNull();
    expect(cleanName("a\u0007b")).toBeNull();
  });
});

describe("personName", () => {
  it("takes letters in any language, with spaces, hyphens and apostrophes between them", () => {
    for (const name of ["Anne-Marie", "O'Brien", "D’Arcy", "Mary  Jo", "José", "Zoë", "Łukasz", "Nguyễn", "李"]) {
      expect(personName(name)).toBe(cleanName(name, 60));
    }
  });

  it("refuses digits, other marks, a lone or doubled separator, and long names", () => {
    for (const name of ["J0hn", "Ann3", "John!", "Smith@", "<b>", "-", "Anne--Marie", "'Brien", "Smith-", "x".repeat(61), ""]) {
      expect(personName(name)).toBeNull();
    }
  });
});

describe("steps", () => {
  it("runs a setup in order and ends after the admin", () => {
    expect(stepAfter("project", false)).toBe("wait");
    expect(stepAfter("migrations", false)).toBe("secrets");
    expect(stepAfter("admin", false)).toBeNull();
  });

  it("runs only migrations and functions in an upgrade", () => {
    expect(stepAfter("migrations", true)).toBe("functions");
    expect(stepAfter("functions", true)).toBeNull();
  });
});

describe("what a release changes", () => {
  it("lists the migrations not yet run, oldest first", () => {
    const all = [{ version: "3" }, { version: "1" }, { version: "2" }];
    expect(pendingMigrations(["1"], all).map((m) => m.version)).toEqual(["2", "3"]);
  });

  it("lists the functions whose files changed", () => {
    const release = [{ slug: "a", hash: "1" }, { slug: "b", hash: "2" }, { slug: "c", hash: "3" }];
    expect(changedFunctions({ a: "1", b: "old" }, release).map((f) => f.slug)).toEqual(["b", "c"]);
  });

  it("names a release by when it was made", () => {
    expect(releaseVersion(new Date("2026-12-27T09:05:03.123Z"))).toBe("20261227T090503Z");
  });
});

describe("sqlText", () => {
  it("doubles quotes", () => {
    expect(sqlText("O'Brien & Co")).toBe("'O''Brien & Co'");
  });
});

describe("switching an organisation off", () => {
  const now = new Date("2027-01-04T12:00:00Z");

  it("is off when suspended or past its end date", () => {
    expect(isOff({ suspended_at: null, licensed_until: null }, now)).toBe(false);
    expect(isOff({ suspended_at: "2027-01-01T00:00:00Z", licensed_until: null }, now)).toBe(true);
    expect(isOff({ suspended_at: null, licensed_until: "2027-01-03T23:59:59Z" }, now)).toBe(true);
    expect(isOff({ suspended_at: null, licensed_until: "2027-02-01T23:59:59Z" }, now)).toBe(false);
  });

  it("licenses 14 days ahead, or to the end date if sooner, and an organisation that is off not at all", () => {
    const id = "0b8f3a52-6c1e-4c4f-9a43-2f8f0d1d6a10";
    expect(JSON.parse(licencePayload(id, true, null, now))).toEqual({ organisation: id, on: true, until: "2027-01-18T12:00:00.000Z", issued: now.toISOString() });
    expect(JSON.parse(licencePayload(id, true, "2027-01-10T23:59:59Z", now)).until).toBe("2027-01-10T23:59:59.000Z");
    expect(JSON.parse(licencePayload(id, false, null, now))).toMatchObject({ on: false, until: now.toISOString() });
  });
});

describe("aalOf", () => {
  const token = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.y`;

  it("reads how far the holder signed in", () => {
    expect(aalOf(token({ sub: "a", aal: "aal2" }))).toBe("aal2");
    expect(aalOf(token({ aal: "aal1", name: "Zoë?>" }))).toBe("aal1");
  });

  it("gives nothing for what isn't a token", () => {
    expect(aalOf("nonsense")).toBeNull();
    expect(aalOf("x.!!!.y")).toBeNull();
    expect(aalOf(token({ sub: "a" }))).toBeNull();
  });
});

describe("paidUntil", () => {
  it("runs to the end of the day picked", () => {
    expect(paidUntil("2027-03-31")).toBe("2027-03-31T23:59:59.000Z");
  });

  it("takes none as no end", () => {
    expect(paidUntil(null)).toBeNull();
    expect(paidUntil("")).toBeNull();
  });

  it("refuses what isn't a day", () => {
    expect(paidUntil(undefined)).toBeUndefined();
    expect(paidUntil("2027-02-30")).toBeUndefined();
    expect(paidUntil("31/03/2027")).toBeUndefined();
    expect(paidUntil(20270331)).toBeUndefined();
  });
});

describe("callerAddress", () => {
  const headers = (h: Record<string, string>) => new Headers(h);

  it("takes Cloudflare's address over anything the caller wrote", () => {
    expect(callerAddress(headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("never takes the first X-Forwarded-For entry, which the caller writes", () => {
    expect(callerAddress(headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).toBe("203.0.113.7");
    expect(callerAddress(headers({ "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("counts a call with no address under one name", () => {
    expect(callerAddress(headers({}))).toBe("unknown");
    expect(callerAddress(headers({ "x-forwarded-for": " , " }))).toBe("unknown");
  });

  it("counts an IPv6 caller by its /64, so a new address in it is no new count", () => {
    expect(callerAddress(headers({ "cf-connecting-ip": "2001:db8:1:2:aaaa::1" }))).toBe("2001:db8:1:2::/64");
    expect(callerAddress(headers({ "cf-connecting-ip": "2001:db8:1:2:bbbb:cccc:dddd:eeee" }))).toBe("2001:db8:1:2::/64");
  });
});

describe("countedAs", () => {
  it("leaves an IPv4 address as it is", () => {
    expect(countedAs("203.0.113.7")).toBe("203.0.113.7");
  });

  it("reads IPv6's shortened forms and capitals the same way", () => {
    expect(countedAs("2001:DB8::1")).toBe("2001:db8:0:0::/64");
    expect(countedAs("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8:0:0::/64");
    expect(countedAs("::1")).toBe("0:0:0:0::/64");
    expect(countedAs("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("counts an IPv4 address written inside IPv6 as the IPv4 address", () => {
    expect(countedAs("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });
});

describe("widerBlock", () => {
  it("gives an IPv6 caller's /48 and nothing for IPv4", () => {
    expect(widerBlock("2001:db8:1:2::/64")).toBe("2001:db8:1::/48");
    expect(widerBlock("203.0.113.7")).toBeNull();
  });
});

describe("missCounts", () => {
  it("counts an IPv6 miss by its /64, its /48 and the domain guessed at", () => {
    expect(missCounts("2001:db8:1:2::/64", "ann@example.com")).toEqual([
      { key: "lookup_miss:2001:db8:1:2::/64", limit: MISSES_AN_HOUR.address },
      { key: "lookup_miss:2001:db8:1::/48", limit: MISSES_AN_HOUR.block },
      { key: "lookup_miss_domain:example.com", limit: MISSES_AN_HOUR.domain, domain: true },
    ]);
  });

  it("counts an IPv4 miss by its address and the domain", () => {
    expect(missCounts("203.0.113.7", "ann@example.com").map((c) => c.key)).toEqual(["lookup_miss:203.0.113.7", "lookup_miss_domain:example.com"]);
  });});

describe("lookupStep", () => {
  it("refuses a caller over its own limit, whatever the domain", () => {
    expect(lookupStep(true, false)).toBe("refuse");
    expect(lookupStep(true, true)).toBe("refuse");
  });

  it("emails a code, never refusing or answering, while its company is being guessed at", () => {
    expect(lookupStep(false, true)).toBe("code");
  });

  it("answers anyone under every limit", () => {
    expect(lookupStep(false, false)).toBe("answer");
  });
});

describe("EMAIL_CODES", () => {
  it("emails an address a few times an hour and gives its code ten tries a day", () => {
    expect(EMAIL_CODES.sentAnHour).toBeLessThanOrEqual(5);
    expect(EMAIL_CODES.triesADay).toBe(10);
  });
});

describe("storage", () => {
  const GB = 1_000_000_000;
  const day = (d: string, stored: number, allowance: number | null, extraOn = false, extraMaxGb = 0, download = 0) =>
    ({ day: d, stored_bytes: stored * GB, allowance_bytes: allowance === null ? null : allowance * GB, extra_on: extraOn, extra_max_gb: extraMaxGb, download_bytes: download * GB });

  it("reads each server once a UTC day, after its nightly count", () => {
    expect(usageDue(null, new Date("2027-01-10T02:59:00Z"))).toBe(false);
    expect(usageDue(null, new Date("2027-01-10T03:00:00Z"))).toBe(true);
    expect(usageDue("2027-01-10", new Date("2027-01-10T12:00:00Z"))).toBe(false);
    expect(usageDue("2027-01-09", new Date("2027-01-10T12:00:00Z"))).toBe(true);
  });

  it("adds up the adjustments still counting on a day", () => {
    const adjustments = [
      { gb: 200, ends_on: null, ended_at: null },
      { gb: 50, ends_on: "2027-01-31", ended_at: null },
      { gb: -20, ends_on: "2026-12-31", ended_at: null },
      { gb: 500, ends_on: null, ended_at: "2027-01-02T00:00:00Z" },
    ];
    expect(adjustmentGb(adjustments, "2027-01-31")).toBe(250);
    expect(adjustmentGb(adjustments, "2027-02-01")).toBe(200);
  });

  it("takes only a real month", () => {
    expect(cleanMonth("2027-01")).toBe("2027-01");
    for (const bad of ["2027-13", "2027-1", "27-01", null, 202701]) expect(cleanMonth(bad)).toBeNull();
  });

  it("bills the average over the allowance, capped at the extra agreed, in whole 100 GB blocks", () => {
    const days = [day("2027-01-01", 520, 500, true, 300, 5), day("2027-01-02", 560, 500, true, 300, 7), day("2027-02-01", 900, 500, true, 300)];
    const january = statement(days, "2027-01");
    expect(january).toMatchObject({ days: 2, storedBytes: 540 * GB, allowanceBytes: 500 * GB, extraBytes: 40 * GB, blocks: 1, downloadBytes: 12 * GB });
    expect(statement(days, "2027-02")).toMatchObject({ extraBytes: 300 * GB, blocks: 3 });
  });

  it("bills nothing over the allowance without extra storage, and says how far over it was", () => {
    expect(statement([day("2027-01-01", 650, 500)], "2027-01")).toMatchObject({ blocks: 0, extraBytes: 0, unbilledOverBytes: 150 * GB });
    expect(statement([day("2027-01-01", 650, null)], "2027-01")).toMatchObject({ blocks: 0, allowanceBytes: null, unbilledOverBytes: 0 });
    expect(statement([], "2027-01")).toMatchObject({ days: 0, blocks: 0 });
  });
});

describe("upgrades and connections", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  it("tries a failing upgrade every minute a few times, then hourly", () => {
    expect(upgradeDue(0, "2027-01-01T11:59:00Z", now)).toBe(true);
    expect(upgradeDue(MAX_ATTEMPTS - 1, "2027-01-01T11:59:00Z", now)).toBe(true);
    expect(upgradeDue(MAX_ATTEMPTS, "2027-01-01T11:30:00Z", now)).toBe(false);
    expect(upgradeDue(MAX_ATTEMPTS, "2027-01-01T11:00:00Z", now)).toBe(true);
  });
  it("counts only a refused refresh as access taken away", () => {
    expect(refreshRefused(400)).toBe(true);
    expect(refreshRefused(401)).toBe(true);
    expect(refreshRefused(429)).toBe(false);
    expect(refreshRefused(500)).toBe(false);
    expect(refreshRefused(503)).toBe(false);
  });
  it("asks again about a lost connection at most hourly", () => {
    expect(lostTryDue(null, now)).toBe(true);
    expect(lostTryDue("2027-01-01T11:30:00Z", now)).toBe(false);
    expect(lostTryDue("2027-01-01T11:00:00Z", now)).toBe(true);
  });
});

describe("breakingStatements", () => {
  it("finds what drops, renames or tightens what the old functions use", () => {
    const sql = [
      "alter table public.files add column note text;",
      "alter table public.files drop column old_note;",
      "-- drop table public.gone; only a comment",
      "drop function if exists public.f(uuid);",
      "alter table public.files rename column a to b;",
      "alter table public.files rename to documents;",
      "alter table public.files alter column note set not null;",
      "alter table public.files alter column size type bigint;",
      "drop policy if exists p on public.files;",
      "drop trigger if exists t on public.files;",
      "create or replace function public.g() returns void language sql as $$ select 1 $$;",
    ].join("\n");
    expect(breakingStatements(sql)).toEqual([
      "alter table public.files drop column old_note;",
      "drop function if exists public.f(uuid);",
      "alter table public.files rename column a to b;",
      "alter table public.files rename to documents;",
      "alter table public.files alter column note set not null;",
      "alter table public.files alter column size type bigint;",
    ]);
  });
  it("finds nothing in a migration that only adds", () => {
    expect(breakingStatements("create table public.t (id uuid);\nalter table public.t add column n int;")).toEqual([]);
  });
});

describe("REGIONS", () => {
  it("offers every region Supabase has, once, as the app's list does", () => {
    expect(Object.keys(REGIONS).sort()).toEqual([
      "ap-northeast-1", "ap-northeast-2", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ca-central-1", "eu-central-1", "eu-central-2",
      "eu-north-1", "eu-west-1", "eu-west-2", "eu-west-3", "sa-east-1", "us-east-1", "us-east-2", "us-west-1", "us-west-2",
    ]);
    expect(new Set(Object.values(REGIONS)).size).toBe(17);
  });
});
