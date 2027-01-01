import "server-only";
import { and, asc, between, eq, min } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { journalEntries } from "@/db/schema";
import { MAX_JOURNAL_NOTE, MOODS, type JournalDay } from "@/lib/calc/journal";
import { todayVN } from "@/lib/format";
import { LedgerError } from "./ledger";

export const journalDateSchema = z.iso.date("Ngày không hợp lệ");

export const journalFormSchema = z.object({
  date: journalDateSchema,
  mood: z
    .enum(["", ...MOODS], "Cảm xúc không hợp lệ")
    .transform((v) => v || null),
  note: z
    .string()
    .trim()
    .max(MAX_JOURNAL_NOTE, "Ghi chú tối đa 5.000 ký tự")
    .transform((v) => v || null),
});
export type JournalForm = z.infer<typeof journalFormSchema>;

/**
 * Query errors carry the parameters (the note itself) in their message, and
 * Postgres repeats the failing row in `detail`. Journal text must never reach
 * the logs, so only the error code gets out.
 */
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const cause = err instanceof Error ? (err.cause ?? err) : null;
    const code = (cause as { code?: unknown } | null)?.code;
    console.error(`[journal] query failed: ${String(code ?? "unknown")}`);
    throw new LedgerError("Không truy cập được nhật ký, hãy thử lại");
  }
}

export async function loadJournal(
  userId: string,
  year: number,
): Promise<{ entries: JournalDay[]; firstDate: string | null }> {
  return guarded(async () => {
    const [entries, [{ first }]] = await Promise.all([
      db
        .select({
          date: journalEntries.entryDate,
          mood: journalEntries.mood,
          note: journalEntries.note,
        })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.userId, userId),
            between(journalEntries.entryDate, `${year}-01-01`, `${year}-12-31`),
          ),
        )
        .orderBy(asc(journalEntries.entryDate)),
      db
        .select({ first: min(journalEntries.entryDate) })
        .from(journalEntries)
        .where(eq(journalEntries.userId, userId)),
    ]);
    return { entries, firstDate: first };
  });
}

export async function saveJournalEntry(
  userId: string,
  { date, mood, note }: JournalForm,
): Promise<"saved" | "deleted"> {
  if (date > todayVN())
    throw new LedgerError("Không ghi nhật ký cho ngày ở tương lai");
  if (!mood && !note) {
    await deleteJournalEntry(userId, date);
    return "deleted";
  }
  await guarded(() =>
    db
      .insert(journalEntries)
      .values({ userId, entryDate: date, mood, note })
      .onConflictDoUpdate({
        target: [journalEntries.userId, journalEntries.entryDate],
        set: { mood, note, updatedAt: new Date() },
      }),
  );
  return "saved";
}

export async function deleteJournalEntry(
  userId: string,
  date: string,
): Promise<void> {
  await guarded(() =>
    db
      .delete(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, userId),
          eq(journalEntries.entryDate, date),
        ),
      ),
  );
}
