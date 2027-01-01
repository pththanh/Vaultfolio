/** Journal against a real Postgres; see cashbook.db.test.ts (npm run test:db). */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { todayVN } from "@/lib/format";

const url = vi.hoisted(() => {
  const test = process.env.TEST_DATABASE_URL;
  if (test && !/_test(\?|$)/.test(test))
    throw new Error("TEST_DATABASE_URL must name a database ending in _test");
  process.env.DATABASE_URL = test ?? "postgres://unused/unused";
  return test;
});

describe.skipIf(!url)("journal (database)", async () => {
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const j = await import("./journal");

  const person = async () =>
    (
      await db
        .insert(s.users)
        .values({
          email: `journal-${crypto.randomUUID()}@test.local`,
          passwordHash: "x",
        })
        .returning()
    )[0].id;
  const save = (userId: string, raw: Record<string, string>) =>
    j.saveJournalEntry(userId, j.journalFormSchema.parse(raw));

  let a: string;
  let b: string;
  beforeAll(async () => {
    a = await person();
    b = await person();
  });

  it("keeps one row per day and overwrites it", async () => {
    await save(a, { date: "2026-03-01", mood: "happy", note: " vui " });
    await save(a, { date: "2026-03-01", mood: "sad", note: "" });
    expect((await j.loadJournal(a, 2026)).entries).toEqual([
      { date: "2026-03-01", mood: "sad", note: null },
    ]);
  });

  it("removes the row when both mood and note are empty", async () => {
    await save(a, { date: "2026-03-02", mood: "", note: "x" });
    expect(await save(a, { date: "2026-03-02", mood: "", note: "  " })).toBe(
      "deleted",
    );
    expect((await j.loadJournal(a, 2026)).entries).toHaveLength(1);
  });

  it("refuses future days and impossible dates", async () => {
    const tomorrow = new Date(Date.parse(todayVN()) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    await expect(
      save(a, { date: tomorrow, mood: "happy", note: "" }),
    ).rejects.toThrow("tương lai");
    await save(a, { date: todayVN(), mood: "happy", note: "" });
    await j.deleteJournalEntry(a, todayVN());
    for (const date of ["2026-02-30", "hôm nay", ""])
      expect(
        j.journalFormSchema.safeParse({ date, mood: "happy", note: "" })
          .success,
      ).toBe(false);
  });

  it("loads one year and reports the first entry", async () => {
    await save(a, { date: "2025-12-31", mood: "normal", note: "" });
    const { entries, firstDate } = await j.loadJournal(a, 2026);
    expect(entries.map((e) => e.date)).toEqual(["2026-03-01"]);
    expect(firstDate).toBe("2025-12-31");
  });

  it("keeps users apart", async () => {
    await save(a, { date: "2026-04-01", mood: "happy", note: "của A" });
    expect(await j.loadJournal(b, 2026)).toEqual({
      entries: [],
      firstDate: null,
    });
    await save(b, { date: "2026-04-01", mood: "sad", note: "của B" });
    await j.deleteJournalEntry(b, "2026-04-01");
    expect((await j.loadJournal(a, 2026)).entries).toContainEqual({
      date: "2026-04-01",
      mood: "happy",
      note: "của A",
    });
  });

  it("never puts the note in an error or a log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = await save(crypto.randomUUID(), {
      date: "2026-04-01",
      mood: "sad",
      note: "BÍ MẬT",
    }).then(
      () => null,
      (e: Error) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(log).toHaveBeenCalledOnce();
    expect(
      `${err!.message} ${err!.stack} ${String(err!.cause)} ${JSON.stringify(log.mock.calls)}`,
    ).not.toContain("BÍ MẬT");
    log.mockRestore();
  });
});
