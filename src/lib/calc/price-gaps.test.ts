import { describe, expect, it } from "vitest";
import { needsClose, type StoredPrice } from "./price-gaps";

const stored = (over: Partial<StoredPrice> = {}): StoredPrice => ({
  source: "dnse",
  stale: false,
  fetchedAt: new Date("2026-12-22T15:30:00+07:00"),
  ...over,
});

describe("needsClose", () => {
  it("wants a session with no stored price", () => {
    expect(needsClose("2026-12-22", undefined)).toBe(true);
  });

  it("keeps a close read after the session ended", () => {
    expect(needsClose("2026-12-22", stored())).toBe(false);
    const at = new Date("2026-12-22T15:00:00+07:00");
    expect(needsClose("2026-12-22", stored({ fetchedAt: at }))).toBe(false);
  });

  it("replaces a price read during the session", () => {
    const at = new Date("2026-12-22T10:00:00+07:00");
    expect(needsClose("2026-12-22", stored({ fetchedAt: at }))).toBe(true);
  });

  it("replaces a price carried forward after a failure", () => {
    expect(needsClose("2026-12-22", stored({ stale: true }))).toBe(true);
  });

  it("never replaces a manual price", () => {
    const at = new Date("2026-12-22T10:00:00+07:00");
    expect(
      needsClose("2026-12-22", stored({ source: "manual", fetchedAt: at })),
    ).toBe(false);
  });
});
