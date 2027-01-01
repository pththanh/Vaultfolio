import { describe, expect, it } from "vitest";
import {
  journalStats,
  journalYear,
  recentNotes,
  yearGrid,
  type JournalDay,
} from "./journal";

const day = (
  date: string,
  mood: JournalDay["mood"],
  note: string | null = null,
): JournalDay => ({ date, mood, note });

describe("yearGrid", () => {
  it("has 12 months with the right number of days", () => {
    const grid = yearGrid(2026, "2027-01-01");
    expect(grid.map((m) => m.days.length)).toEqual([
      31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
    ]);
    expect(grid[0].days[0].date).toBe("2026-01-01");
    expect(grid[11].days[30].date).toBe("2026-12-31");
  });

  it("includes 29 February in leap years", () => {
    expect(yearGrid(2028, "2028-03-01")[1].days.at(-1)!.date).toBe(
      "2028-02-29",
    );
  });

  it("locks only the days after today", () => {
    const days = yearGrid(2027, "2027-01-02")[0].days;
    expect(days.slice(0, 3).map((d) => d.future)).toEqual([false, false, true]);
    expect(
      yearGrid(2026, "2027-01-01").some((m) => m.days.some((d) => d.future)),
    ).toBe(false);
  });
});

describe("journalStats", () => {
  it("counts moods and notes separately", () => {
    expect(
      journalStats([
        day("2026-01-01", "happy", "a"),
        day("2026-01-02", "happy"),
        day("2026-01-03", "sad"),
        day("2026-01-04", null, "chỉ ghi chú"),
      ]),
    ).toEqual({ happy: 2, normal: 0, sad: 1, notes: 2, days: 4 });
  });
});

describe("recentNotes", () => {
  it("returns the newest notes first and skips days without one", () => {
    const rows = [
      day("2026-03-01", "sad", "b"),
      day("2026-12-01", "happy"),
      day("2026-01-01", null, "a"),
      day("2026-10-01", "normal", "c"),
    ];
    expect(recentNotes(rows, 2).map((r) => r.note)).toEqual(["c", "b"]);
  });
});

describe("journalYear", () => {
  const today = "2027-01-01";

  it("defaults to this year, with last year always reachable", () => {
    expect(journalYear(undefined, null, today)).toEqual({
      year: 2027,
      prev: 2026,
      next: null,
    });
    expect(journalYear("2026", null, today)).toEqual({
      year: 2026,
      prev: null,
      next: 2027,
    });
  });

  it("reaches back to the first entry", () => {
    expect(journalYear("2026", "2024-05-01", today).prev).toBe(2025);
    expect(journalYear("2024", "2024-05-01", today).prev).toBeNull();
  });

  it("falls back to this year on anything out of range", () => {
    for (const raw of ["2028", "1999", "abc", "", "2026.5"])
      expect(journalYear(raw, null, today).year).toBe(2027);
  });
});
