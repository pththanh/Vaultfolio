/** Mood journal: one optional mood and note per day. Dates are "YYYY-MM-DD" in Vietnam time. */
export const MOODS = ["happy", "normal", "sad"] as const;
export type Mood = (typeof MOODS)[number];

export const MAX_JOURNAL_NOTE = 5_000;

export interface JournalDay {
  date: string;
  mood: Mood | null;
  note: string | null;
}

export interface GridMonth {
  month: number;
  days: { date: string; future: boolean }[];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function yearGrid(year: number, today: string): GridMonth[] {
  return Array.from({ length: 12 }, (_, m) => ({
    month: m + 1,
    days: Array.from(
      { length: new Date(Date.UTC(year, m + 1, 0)).getUTCDate() },
      (_, d) => {
        const date = `${year}-${pad(m + 1)}-${pad(d + 1)}`;
        return { date, future: date > today };
      },
    ),
  }));
}

export function journalStats(rows: JournalDay[]) {
  const stats = { happy: 0, normal: 0, sad: 0, notes: 0, days: rows.length };
  for (const r of rows) {
    if (r.mood) stats[r.mood]++;
    if (r.note) stats.notes++;
  }
  return stats;
}

export function recentNotes(rows: JournalDay[], limit: number): JournalDay[] {
  return rows
    .filter((r) => r.note)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit);
}

/**
 * The year to show and its neighbours. Last year is always reachable so its
 * days can still be filled in; further back only as far as the first entry.
 */
export function journalYear(
  raw: string | undefined,
  firstDate: string | null,
  today: string,
): { year: number; prev: number | null; next: number | null } {
  const last = Number(today.slice(0, 4));
  const first = Math.min(
    last - 1,
    firstDate ? Number(firstDate.slice(0, 4)) : last,
  );
  const asked = raw && /^\d{4}$/.test(raw) ? Number(raw) : last;
  const year = asked >= first && asked <= last ? asked : last;
  return {
    year,
    prev: year > first ? year - 1 : null,
    next: year < last ? year + 1 : null,
  };
}
