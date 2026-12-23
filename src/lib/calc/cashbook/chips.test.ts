import { describe, expect, it } from "vitest";
import { MAX_PINNED, pickCategoryChips } from "./chips";

const ids = (n: number, p: string) =>
  Array.from({ length: n }, (_, i) => `${p}${i}`);

describe("pickCategoryChips", () => {
  it("puts pinned first, then fills with recent, then fallback", () => {
    expect(
      pickCategoryChips({
        pinned: ["p1", "p2"],
        recent: ["r1", "p1", "r2"],
        fallback: ["f1", "r1", "f2"],
        limit: 6,
      }),
    ).toEqual(["p1", "p2", "r1", "r2", "f1", "f2"]);
  });

  it("stops at the limit", () => {
    expect(
      pickCategoryChips({
        pinned: [],
        recent: ids(12, "r"),
        fallback: ids(3, "f"),
        limit: 10,
      }),
    ).toEqual(ids(10, "r"));
  });

  it("shows only pinned when they fill every slot", () => {
    expect(
      pickCategoryChips({
        pinned: ids(MAX_PINNED, "p"),
        recent: ["r1"],
        fallback: ["f1"],
      }),
    ).toEqual(ids(MAX_PINNED, "p"));
  });

  it("returns fewer when there is not enough to choose from", () => {
    expect(
      pickCategoryChips({ pinned: [], recent: [], fallback: ["f1", "f1"] }),
    ).toEqual(["f1"]);
  });
});
