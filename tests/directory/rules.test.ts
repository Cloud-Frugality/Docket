import { describe, expect, it } from "vitest";
import {
  changedFunctions, cleanDomain, cleanEmail, cleanName, domainOf, isGlobalAdmin, isOff, isPublicDomain, licencePayload, normaliseCode,
  pendingMigrations, releaseVersion, setupCode, sqlText, stepAfter, txtProves, txtRecord,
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

describe("DNS proof", () => {
  it("names the record and its value", () => {
    expect(txtRecord("example.com", "abc")).toEqual({ name: "_docket.example.com", value: "docket-verify=abc" });
  });

  it("finds the proof among other answers, quoted or split", () => {
    expect(txtProves(['"v=spf1 -all"', '"docket-verify=abc"'], "abc")).toBe(true);
    expect(txtProves(['"docket-ver" "ify=abc"'], "abc")).toBe(true);
    expect(txtProves(['"docket-verify=abcd"'], "abc")).toBe(false);
    expect(txtProves([], "abc")).toBe(false);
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

describe("isGlobalAdmin", () => {
  it("is Users & Access Roles write at All", () => {
    expect(isGlobalAdmin([{ entity: "Users & Access Roles", writeLevel: 2 }])).toBe(true);
    expect(isGlobalAdmin([{ entity: "Users & Access Roles", writeLevel: 1 }])).toBe(false);
    expect(isGlobalAdmin([{ entity: "Clients", writeLevel: 2 }])).toBe(false);
    expect(isGlobalAdmin(null)).toBe(false);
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
