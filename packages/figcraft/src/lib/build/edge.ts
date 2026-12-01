// Edge cases: showcase variants with `edgeCase: true` (or named `edge…`) and screens with `edgeCase: true` are drawn on the
// Edge Cases page instead of their normal place.
import type { CacheEntry, CacheVariant } from '../capture/cache-types';
import { ok } from './geometry';

/** A variant the showcase marks as an extreme: `edgeCase: true`, or a name that starts with `edge`. */
export const isEdgeVariant = (v: Pick<CacheVariant, 'name' | 'edgeCase'>): boolean => v.edgeCase === true || /^edge/i.test(v.name ?? '');

/**
 * Splits a class into what stays on the page of its tier and its edge variants (an entry with only their captures, null
 * for none). A class none of whose drawn captures is a normal one stays whole on its tier page: its component set must
 * exist there for the coverage check.
 */
// DEVIATION: not in the old pipeline (it had no edge cases); a class with only edge variants is not moved.
export function splitEdge(entry: CacheEntry): { normal: CacheEntry; edge: CacheEntry | null } {
  const edgeVariants = new Set(entry.variants.filter(isEdgeVariant).map((v) => v.index));
  const drawn = entry.captures.filter(ok);
  if (!edgeVariants.size || !drawn.some((c) => edgeVariants.has(c.variant)) || !drawn.some((c) => !edgeVariants.has(c.variant))) return { normal: entry, edge: null };
  return {
    normal: { ...entry, captures: entry.captures.filter((c) => !edgeVariants.has(c.variant)) },
    edge: { ...entry, captures: entry.captures.filter((c) => edgeVariants.has(c.variant)) },
  };
}
