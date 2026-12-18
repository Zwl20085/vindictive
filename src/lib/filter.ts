/**
 * Board search and filter chips. A filter only hides tiles: the NEXT marker
 * still names the next tip overall, and manual order is untouched.
 */
import type { Kind, Tip } from '../types';

export interface BoardFilter {
  /** Free text, matched case-insensitively against title, body, tags and location. */
  text: string;
  kind?: Kind;
  tag?: string;
}

export const NO_FILTER: BoardFilter = { text: '' };

/** True when the filter hides anything at all. */
export function isFiltering(filter: BoardFilter | undefined): filter is BoardFilter {
  return !!filter && (filter.text.trim() !== '' || filter.kind !== undefined || filter.tag !== undefined);
}

export function matchesFilter(tip: Tip, filter: BoardFilter): boolean {
  if (filter.kind && tip.kind !== filter.kind) return false;
  const tags = tip.tags ?? [];
  if (filter.tag && !tags.some((tag) => tag.toLowerCase() === filter.tag?.toLowerCase())) return false;
  const needle = filter.text.trim().toLowerCase();
  if (!needle) return true;
  return [tip.title, tip.body, tip.location ?? '', ...tags].some((text) => text.toLowerCase().includes(needle));
}

export interface FilterChips {
  kinds: Kind[];
  tags: string[];
}

const KIND_ORDER: readonly Kind[] = ['deadline', 'event', 'task', 'reading', 'note'];

/** The kinds and tags (most used first, then by name) found among `tips`. */
export function filterChips(tips: readonly Tip[], maxTags = 12): FilterChips {
  const kinds = KIND_ORDER.filter((kind) => tips.some((tip) => tip.kind === kind));
  const counts = new Map<string, number>();
  for (const tip of tips) for (const tag of tip.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const tags = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxTags)
    .map(([tag]) => tag);
  return { kinds, tags };
}
