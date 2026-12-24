import { describe, expect, it } from "vitest";
import { parseAccent, storedAccent } from "../../supabase/functions/_shared/accent.ts";

describe("parseAccent", () => {
  it("keeps a colour as # and capitals", () => {
    expect(parseAccent("#0f6cbd")).toEqual({ ok: true, accent: "#0F6CBD" });
    expect(parseAccent(" D81E6C ")).toEqual({ ok: true, accent: "#D81E6C" });
  });

  it("takes nothing as Docket's blue", () => {
    expect(parseAccent(null)).toEqual({ ok: true, accent: null });
    expect(parseAccent("")).toEqual({ ok: true, accent: null });
  });

  it("refuses what isn't a colour", () => {
    expect(parseAccent("blue").ok).toBe(false);
    expect(parseAccent("#12345").ok).toBe(false);
    expect(parseAccent("#1234567").ok).toBe(false);
    expect(parseAccent(255)).toEqual({ ok: false, error: "The accent colour must be text, as #0F6CBD." });
  });
});

describe("storedAccent", () => {
  it("gives null for anything that isn't a kept colour", () => {
    expect(storedAccent("#0F6CBD")).toBe("#0F6CBD");
    expect(storedAccent("#0f6cbd")).toBeNull();
    expect(storedAccent(null)).toBeNull();
  });
});
