import type { Metadata } from "next";
import { journalYear } from "@/lib/calc/journal";
import { todayVN } from "@/lib/format";
import { loadJournal } from "@/server/journal";
import { requireUser } from "@/server/session";
import { JournalBoard } from "./journal-board";

export const metadata: Metadata = { title: "Nhật ký" };

export default async function JournalPage({
  searchParams,
}: PageProps<"/admin/journal">) {
  const user = await requireUser();
  const { year: raw } = await searchParams;
  const today = todayVN();
  const thisYear = Number(today.slice(0, 4));
  // This year is always loaded: "Hôm nay của bạn" works from any year.
  const current = await loadJournal(user.id, thisYear);
  const nav = journalYear(
    typeof raw === "string" ? raw : undefined,
    current.firstDate,
    today,
  );
  const entries =
    nav.year === thisYear
      ? current.entries
      : (await loadJournal(user.id, nav.year)).entries;

  return (
    <JournalBoard
      {...nav}
      today={today}
      entries={entries}
      todayEntry={current.entries.find((e) => e.date === today) ?? null}
    />
  );
}
