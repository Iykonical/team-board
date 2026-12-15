import { generateKeyBetween } from "fractional-indexing";

// Returns a position key that places an item at `index` among `siblings`.
// `siblings` must be sorted by position and must NOT include the item being placed.
// An index past either end is clamped, so a stale index from the client still lands somewhere sensible.
//
// Example: siblings a0, a1, a2 and index 1 gives a key between a0 and a1 (e.g. "a0V").
export function positionForIndex(siblings: { position: string }[], index: number): string {
  const i = Math.max(0, Math.min(index, siblings.length));
  const before = siblings[i - 1]?.position ?? null;
  const after = siblings[i]?.position ?? null;
  return generateKeyBetween(before, after);
}

// Sort order for anything with a position. id breaks ties so the order is always stable.
export const byPosition = [{ position: "asc" as const }, { id: "asc" as const }];
