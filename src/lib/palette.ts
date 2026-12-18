/**
 * Ranking for the Ctrl+K palette: a small fuzzy match over labels. A prefix
 * beats a word start, which beats a substring, which beats the letters in
 * order with gaps (fewer gaps first). Case and outer spaces are ignored.
 */

const PREFIX = 3000;
const WORD_START = 2000;
const SUBSTRING = 1000;
const SCATTERED = 500;

/** How well `query` matches `text`; `undefined` when it does not. Higher is better. */
export function fuzzyScore(query: string, text: string): number | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const s = text.toLowerCase();
  const at = s.indexOf(q);
  if (at === 0) return PREFIX - s.length;
  if (at > 0) {
    const wordStart = s.split(/[\s\-_/#]+/).some((word) => word.startsWith(q));
    return (wordStart ? WORD_START : SUBSTRING) - at;
  }
  let from = 0;
  let gaps = 0;
  for (const ch of q) {
    const found = s.indexOf(ch, from);
    if (found < 0) return undefined;
    gaps += found - from;
    from = found + 1;
  }
  return Math.max(1, SCATTERED - gaps);
}

/**
 * The entries that match `query`, best first (ties keep their order). With
 * `groupOf` and `perGroup`, at most that many per group are kept.
 */
export function rankEntries<T>(entries: readonly T[], query: string, labelOf: (entry: T) => string, groupOf?: (entry: T) => string, perGroup = Infinity): T[] {
  const ranked = entries
    .map((entry, index) => ({ entry, index, score: fuzzyScore(query, labelOf(entry)) }))
    .filter((x): x is { entry: T; index: number; score: number } => x.score !== undefined)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const counts = new Map<string, number>();
  return ranked
    .filter(({ entry }) => {
      const group = groupOf?.(entry) ?? '';
      const n = counts.get(group) ?? 0;
      counts.set(group, n + 1);
      return n < perGroup;
    })
    .map((x) => x.entry);
}
