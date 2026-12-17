// The multi-ornament cart: 1 to 100 items, each on its own free branch with its own type, colour and
// wish. Pure functions, so the rules are unit-tested without a wallet, WebGL or a network.
import { randomFreeSlot, SLOT_COUNT } from "../ui/placement";
import { utf8Bytes } from "../lib";

export const CART_MAX = 100;
export const CART_PRESETS = [1, 5, 10, 25, 50, 100] as const;
export const WISH_MAX_BYTES = 280;
export const CART_KEY = "imd-tree-cart-v1";

export interface CartItem { id: string; slot: number; kind: number; color: string; wish: string }
export interface Cart { items: CartItem[]; nextId: number }
export const EMPTY_CART: Cart = { items: [], nextId: 1 };

export type ItemProblem = "wish-empty" | "wish-long" | "slot-taken" | "slot-duplicate" | "slot-invalid" | "kind-invalid" | "color-invalid";
export const PROBLEM_TEXT: Record<ItemProblem, string> = {
  "wish-empty": "Write a wish (1 to 280 bytes).",
  "wish-long": "Shorten the wish to 280 bytes or less.",
  "slot-taken": "This branch is taken. Shuffle it or choose another.",
  "slot-duplicate": "Another cart item uses this branch.",
  "slot-invalid": "Pick a branch from 0 to 9999.",
  "kind-invalid": "Pick an ornament type.",
  "color-invalid": "Pick a colour.",
};

export const clampCount = (n: number) => Math.max(1, Math.min(CART_MAX, Math.floor(Number.isFinite(n) ? n : 1)));

/**
 * Grow or shrink the cart to `count` items. Existing items keep their branch and content; new ones
 * get distinct random free branches (never occupied, never another cart item's, never `reserved`)
 * and copy `template`. Returns the cart and how many items could not be placed on a nearly full tree.
 */
export function resizeCart(cart: Cart, count: number, occupied: ReadonlySet<number>, template: Omit<CartItem, "id" | "slot">,
  opts: { reserved?: Iterable<number | null | undefined>; rng?: () => number } = {}): { cart: Cart; short: number } {
  const want = clampCount(count);
  if (want <= cart.items.length) return { cart: { ...cart, items: cart.items.slice(0, want) }, short: 0 };
  const items = [...cart.items];
  const used = new Set<number>(items.map((i) => i.slot));
  for (const r of opts.reserved ?? []) if (r != null) used.add(r);
  let nextId = cart.nextId, short = 0;
  while (items.length < want) {
    const slot = randomFreeSlot(occupied, { exclude: used, rng: opts.rng });
    if (slot == null) { short = want - items.length; break; }
    used.add(slot);
    items.push({ id: `c${nextId++}`, slot, ...template });
  }
  return { cart: { items, nextId }, short };
}

/** A new distinct free branch for one item (Shuffle), or null when no other branch is free. */
export function shuffleItem(cart: Cart, id: string, occupied: ReadonlySet<number>, opts: { reserved?: Iterable<number | null | undefined>; rng?: () => number } = {}): Cart | null {
  const exclude = new Set<number>(cart.items.map((i) => i.slot));
  for (const r of opts.reserved ?? []) if (r != null) exclude.add(r);
  const slot = randomFreeSlot(occupied, { exclude, rng: opts.rng });
  if (slot == null) return null;
  return { ...cart, items: cart.items.map((i) => (i.id === id ? { ...i, slot } : i)) };
}

/** Re-pick every branch at once, still distinct and free. */
export function shuffleAll(cart: Cart, occupied: ReadonlySet<number>, opts: { reserved?: Iterable<number | null | undefined>; rng?: () => number } = {}): Cart {
  const used = new Set<number>();
  for (const r of opts.reserved ?? []) if (r != null) used.add(r);
  const items = cart.items.map((i) => {
    const slot = randomFreeSlot(occupied, { exclude: used, rng: opts.rng }) ?? i.slot;
    used.add(slot);
    return { ...i, slot };
  });
  return { ...cart, items };
}

export function updateItem(cart: Cart, id: string, patch: Partial<Omit<CartItem, "id">>): Cart {
  return { ...cart, items: cart.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) };
}
export function removeItem(cart: Cart, id: string): Cart {
  return { ...cart, items: cart.items.filter((i) => i.id !== id) };
}

export interface BulkFill { kind?: number; color?: string; wish?: string; onlyEmptyWishes?: boolean }
/** Apply type, colour and/or wish to every item. With onlyEmptyWishes the wish fills blanks only. */
export function bulkFill(cart: Cart, f: BulkFill): Cart {
  return {
    ...cart,
    items: cart.items.map((i) => ({
      ...i,
      ...(f.kind != null ? { kind: f.kind } : {}),
      ...(f.color != null ? { color: f.color } : {}),
      ...(f.wish != null && (!f.onlyEmptyWishes || i.wish.trim() === "") ? { wish: f.wish } : {}),
    })),
  };
}

/** Every problem of every item, by id. An empty map means the cart can be planned. */
export function cartProblems(cart: Cart, occupied: ReadonlySet<number>): Map<string, ItemProblem[]> {
  const out = new Map<string, ItemProblem[]>();
  const counts = new Map<number, number>();
  for (const i of cart.items) counts.set(i.slot, (counts.get(i.slot) ?? 0) + 1);
  for (const i of cart.items) {
    const p: ItemProblem[] = [];
    const bytes = utf8Bytes(i.wish);
    if (i.wish.trim() === "" || bytes === 0) p.push("wish-empty");
    if (bytes > WISH_MAX_BYTES) p.push("wish-long");
    if (!Number.isInteger(i.slot) || i.slot < 0 || i.slot >= SLOT_COUNT) p.push("slot-invalid");
    else if (occupied.has(i.slot)) p.push("slot-taken");
    if ((counts.get(i.slot) ?? 0) > 1) p.push("slot-duplicate");
    if (!Number.isInteger(i.kind) || i.kind < 1 || i.kind > 7) p.push("kind-invalid");
    if (!/^#[0-9a-f]{6}$/i.test(i.color)) p.push("color-invalid");
    if (p.length) out.set(i.id, p);
  }
  return out;
}

/** The exact ETH every item sends (the contract's own price for its kind) and the cart total. */
export function cartTotals(cart: Cart, prices: readonly bigint[] | undefined) {
  if (!prices) return null;
  const perKind = new Map<number, number>();
  let total = 0n;
  for (const i of cart.items) {
    total += prices[i.kind - 1];
    perKind.set(i.kind, (perKind.get(i.kind) ?? 0) + 1);
  }
  return { total, perKind };
}

export function loadCart(storage: Pick<Storage, "getItem"> = localStorage): Cart {
  try {
    const raw = storage.getItem(CART_KEY);
    if (!raw) return EMPTY_CART;
    const c = JSON.parse(raw) as Partial<Cart>;
    const seen = new Set<string>();
    const items = (Array.isArray(c.items) ? c.items : []).filter((i): i is CartItem =>
      !!i && typeof i.id === "string" &&
      Number.isInteger(i.slot) && i.slot >= 0 && i.slot < SLOT_COUNT && Number.isInteger(i.kind) && i.kind >= 1 && i.kind <= 7 &&
      typeof i.color === "string" && /^#[0-9a-f]{6}$/i.test(i.color) && typeof i.wish === "string" &&
      !seen.has(i.id) && (seen.add(i.id), true)).slice(0, CART_MAX)
      .map((i) => ({ id: i.id, slot: i.slot, kind: i.kind, color: i.color, wish: i.wish.slice(0, 600) }));
    const maxId = Math.max(0, ...items.map((i) => Number(i.id.slice(1)) || 0));
    return { items, nextId: Math.max(Number(c.nextId) || 1, maxId + 1) };
  } catch { return EMPTY_CART; }
}
export function saveCart(c: Cart, storage: Pick<Storage, "setItem"> = localStorage) {
  try { storage.setItem(CART_KEY, JSON.stringify(c)); } catch { /* private mode: memory only */ }
}

// ---------------------------------------------------------------- grouping by simulated gas

/** Conservative wallet limits. EIP-5792 wallets commonly cap a batch at 10 calls; EIP-7825 caps one transaction at 2^24 gas. */
export const LIMITS = { maxCallsPerGroup: 10, maxGasPerGroup: 12_000_000n, marginPct: 25n, perCallOverhead: 10_000n, groupBase: 30_000n } as const;
export type Limits = { maxCallsPerGroup: number; maxGasPerGroup: bigint; marginPct: bigint; perCallOverhead: bigint; groupBase: bigint };

/** Simulated gas with the safety margin added. */
export const withMargin = (gas: bigint, l: Limits = LIMITS) => gas + (gas * l.marginPct + 99n) / 100n;

/**
 * Split items, in cart order, into groups whose margined gas fits the per-group gas cap and whose
 * size fits the wallet's call limit. Single mode makes one group per item. Throws when one item
 * alone exceeds the cap (it could never be sent).
 */
export function planGroups<T extends { gas: bigint }>(items: T[], mode: "atomic" | "single", l: Limits = LIMITS): { items: T[]; gas: bigint }[] {
  const groups: { items: T[]; gas: bigint }[] = [];
  let cur: T[] = [], gas = 0n;
  const close = () => { if (cur.length) groups.push({ items: cur, gas }); cur = []; gas = 0n; };
  for (const it of items) {
    const g = withMargin(it.gas, l) + (mode === "atomic" ? l.perCallOverhead : 0n);
    const base = mode === "atomic" ? l.groupBase : 0n;
    if (base + g > l.maxGasPerGroup) throw new Error(`One purchase needs ${g} gas, above the ${l.maxGasPerGroup} limit per transaction.`);
    if (mode === "single" || cur.length >= l.maxCallsPerGroup || (cur.length > 0 && gas + g > l.maxGasPerGroup)) close();
    if (!cur.length) gas = base;
    cur.push(it); gas += g;
  }
  close();
  return groups;
}
