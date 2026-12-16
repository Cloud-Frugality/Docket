import { describe, expect, it } from "vitest";
import { parseCompany, storedCompany } from "../../supabase/functions/_shared/company.ts";

describe("parseCompany", () => {
  it("trims and leaves out what is empty", () => {
    expect(parseCompany({ registeredName: "  Acme Ltd ", city: "", taxNumber: null })).toEqual({ ok: true, company: { registeredName: "Acme Ltd" } });
  });

  it("drops a trading name that is the registered one", () => {
    expect(parseCompany({ registeredName: "Acme Ltd", tradingName: "acme ltd" })).toEqual({ ok: true, company: { registeredName: "Acme Ltd" } });
  });

  it("ignores keys it doesn't know", () => {
    expect(parseCompany({ registeredName: "Acme", bank: "x" })).toEqual({ ok: true, company: { registeredName: "Acme" } });
  });

  it("refuses what isn't text or is too long", () => {
    expect(parseCompany({ city: 5 })).toEqual({ ok: false, error: "City must be text." });
    expect(parseCompany({ postalCode: "x".repeat(21) })).toEqual({ ok: false, error: "Postal code must be 20 characters or fewer." });
    expect(parseCompany("acme").ok).toBe(false);
  });
});

describe("storedCompany", () => {
  it("keeps only known keys with text", () => {
    expect(storedCompany({ registeredName: "Acme", city: " ", other: "x", taxNumber: 4 })).toEqual({ registeredName: "Acme" });
    expect(storedCompany(null)).toEqual({});
  });
});
