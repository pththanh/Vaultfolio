export interface StoredPrice {
  source: string;
  stale: boolean;
  fetchedAt: Date;
}

/** HOSE/HNX/UPCOM are closed and the daily bar is final by 15:00 Vietnam time. */
const SESSION_END = "T15:00:00+07:00";

/** Whether the close of a session still has to be read from the source. */
export function needsClose(
  date: string,
  stored: StoredPrice | undefined,
): boolean {
  if (!stored) return true;
  if (stored.source === "manual") return false;
  return stored.stale || stored.fetchedAt < new Date(date + SESSION_END);
}
