/** Most categories a user can pin per kind; also the number of quick-entry chips. */
export const MAX_PINNED = 10;

/** Quick-entry chips: pinned first, then recently used, then fallback, without repeats. */
export function pickCategoryChips({
  pinned,
  recent,
  fallback,
  limit = MAX_PINNED,
}: {
  pinned: readonly string[];
  recent: readonly string[];
  fallback: readonly string[];
  limit?: number;
}): string[] {
  const out = new Set<string>();
  for (const id of [...pinned, ...recent, ...fallback]) {
    if (out.size >= limit) break;
    out.add(id);
  }
  return [...out];
}
