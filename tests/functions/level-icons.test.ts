import { describe, expect, it } from "vitest";
import { LEVEL_ICONS, cleanLevelIcon } from "../../supabase/functions/_shared/terms.ts";

describe("level icons", () => {
  it("keeps an icon from the list, in capitals", () => {
    expect(cleanLevelIcon("E77B")).toBe("E77B");
    expect(cleanLevelIcon("e821")).toBe("E821");
  });

  it("refuses anything else", () => {
    expect(cleanLevelIcon("E000")).toBeNull();
    expect(cleanLevelIcon("")).toBeNull();
    expect(cleanLevelIcon(42)).toBeNull();
    expect(cleanLevelIcon("<script>")).toBeNull();
  });

  it("offers the two defaults", () => {
    expect(LEVEL_ICONS).toContain("E77B");
    expect(LEVEL_ICONS).toContain("E821");
    expect(LEVEL_ICONS).toContain("E8B7");
    expect(new Set(LEVEL_ICONS).size).toBe(LEVEL_ICONS.length);
  });
});
