// Automatic branch placement: a random free slot from confirmed onchain occupancy.
// Pure functions, so the rules are unit-tested without WebGL or a wallet.

export const SLOT_COUNT = 10000;

/**
 * A uniformly random slot that is not occupied and not excluded, or null when none is left.
 * `occupied` is the set of slots holding a confirmed ornament (plus any slot a pre-purchase recheck
 * found taken). A few random probes find a free slot at once on a sparse tree; on a crowded tree it
 * falls back to listing every free slot, so the answer never depends on luck.
 */
export function randomFreeSlot(
  occupied: ReadonlySet<number>,
  opts: { exclude?: Iterable<number | null | undefined>; rng?: () => number; count?: number } = {},
): number | null {
  const count = opts.count ?? SLOT_COUNT, rng = opts.rng ?? Math.random;
  const skip = new Set<number>();
  for (const s of opts.exclude ?? []) if (s != null) skip.add(s);
  const blocked = (s: number) => occupied.has(s) || skip.has(s);
  for (let i = 0; i < 48; i++) {
    const s = Math.min(count - 1, Math.floor(rng() * count));
    if (!blocked(s)) return s;
  }
  const free: number[] = [];
  for (let s = 0; s < count; s++) if (!blocked(s)) free.push(s);
  if (!free.length) return null;
  return free[Math.min(free.length - 1, Math.floor(rng() * free.length))];
}

/** Free slots left, from the same occupancy the picker uses. */
export function freeSlotCount(occupied: ReadonlySet<number>, count = SLOT_COUNT): number {
  let taken = 0;
  for (const s of occupied) if (Number.isInteger(s) && s >= 0 && s < count) taken++;
  return count - taken;
}

/**
 * Where the draft stands. "taken" means the chosen slot is occupied at the confirmed block or by the
 * purchase-time recheck: the visitor must confirm a suggested branch before Buy is enabled again.
 */
export type PlacementState =
  | { status: "loading" }
  | { status: "full" }
  | { status: "none" }
  | { status: "free"; slot: number }
  | { status: "taken"; slot: number; suggestion: number | null };

export function placementState(p: {
  ready: boolean; slot: number | null; occupied: ReadonlySet<number>; suggestion: number | null;
}): PlacementState {
  if (!p.ready) return p.slot != null ? { status: "free", slot: p.slot } : { status: "loading" };
  if (p.slot != null && p.occupied.has(p.slot)) return { status: "taken", slot: p.slot, suggestion: p.suggestion };
  if (p.slot != null) return { status: "free", slot: p.slot };
  return freeSlotCount(p.occupied) === 0 ? { status: "full" } : { status: "none" };
}
