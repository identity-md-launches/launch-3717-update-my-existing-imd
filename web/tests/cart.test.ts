// Cart: 1-100 items on distinct free branches, per-item edits, bulk fill, and the checkout engine
// against a simulated V4 contract and wallet: atomic EIP-5792 groups, single purchases, reloads,
// races, rejections, referrals and a 100-item run. No network.
import { describe, expect, it } from "vitest";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, type Abi, type Address, type Hash } from "viem";
import v4abi from "../public/abi/ImdChristmasTreeV4.json";
import {
  bulkFill, cartProblems, cartTotals, CART_PRESETS, EMPTY_CART, loadCart, planGroups, resizeCart, saveCart, shuffleAll, shuffleItem, LIMITS, type Cart,
} from "../src/cart/model";
import {
  applyChanges, atomicSupport, checkGroup, loadRun, markNotSent, nextGroup, planRun, recheckGroup, remainingItems, runBusy, runTotals, saveRun, sendGroup,
  type Deps, type Run,
} from "../src/cart/engine";
import { hexToColor, ZERO } from "../src/lib";

const abi = v4abi as Abi;
const C = "0xB17540eB2fB03Ef710107B5815162463Ff017C1f" as Address;
const BUYER = "0x1111111111111111111111111111111111111111" as Address;
const OTHER = "0x2222222222222222222222222222222222222222" as Address;
const REF = "0x3333333333333333333333333333333333333333" as Address;
const PRICES = [1n, 2n, 3n, 5n, 8n, 12n, 20n].map((x) => x * 10n ** 15n);
const tpl = { kind: 1, color: "#c8102e", wish: "Peace" };
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** A simulated chain + wallet with V4's buy() rules: price, free slot, wish bytes, referrer credited only if it owns an ornament. */
function world(opts: { atomic?: string; rejectAt?: number; callsStatus?: number; partial?: boolean; hangSend?: boolean } = {}) {
  const owners = new Map<number, Address>();
  const logs: Record<string, unknown>[] = [];
  let block = 1000n, batches = 0, txs = 0;
  const sent: { calls: { slot: number; kind: number; color: number; wish: string; ref: Address; value: bigint }[] }[] = [];
  const results = new Map<string, unknown>();
  const receipts = new Map<string, { status: "success" | "reverted"; blockNumber: bigint; logs: unknown[] }>();
  const st = { salesClosed: null as string | null, chain: 1, account: BUYER as Address | undefined };
  const buy = (from: Address, slot: number, kind: number, color: number, wish: string, ref: Address, value: bigint) => {
    if (owners.has(slot)) throw new Error("SlotTaken");
    if (value !== PRICES[kind - 1]) throw new Error("WrongPrice");
    if (!wish || new TextEncoder().encode(wish).length > 280) throw new Error("WishTooLong");
    owners.set(slot, from);
    const log = {
      address: C, blockNumber: ++block, logIndex: 0, transactionIndex: 0, blockHash: `0x${"ab".repeat(32)}`, transactionHash: `0x${"cd".repeat(32)}`, removed: false,
      topics: encodeEventTopics({ abi, eventName: "OrnamentBought", args: { slot, buyer: from, referrer: ref } } as never),
      data: encodeAbiParameters([{ type: "uint8" }, { type: "uint24" }, { type: "string" }], [kind, color, wish]),
    };
    logs.push(log);
    return log;
  };
  const decode = (data: `0x${string}`) => { const d = decodeFunctionData({ abi, data }); const [slot, kind, color, wish, ref] = d.args as [number, number, number, string, Address]; return { slot: Number(slot), kind: Number(kind), color: Number(color), wish, ref }; };
  const client = {
    readContract: async (a: { functionName: string; args: unknown[] }) => {
      if (a.functionName === "ornaments") return [owners.get(Number(a.args[0])) ?? ZERO];
      if (a.functionName === "slotsOf") return [...owners].filter(([, o]) => o.toLowerCase() === String(a.args[0]).toLowerCase()).map(([s]) => s);
      throw new Error(a.functionName);
    },
    estimateGas: async (a: { data: `0x${string}`; value: bigint }) => {
      const c = decode(a.data);
      if (owners.has(c.slot)) throw new Error("SlotTaken");
      if (a.value !== PRICES[c.kind - 1]) throw new Error("WrongPrice");
      return 150_000n + BigInt(new TextEncoder().encode(c.wish).length) * 700n;
    },
    estimateFeesPerGas: async () => ({ maxFeePerGas: 2_000_000_000n }),
    getBlockNumber: async () => block,
    getChainId: async () => 1,
    getTransactionReceipt: async ({ hash }: { hash: Hash }) => { const r = receipts.get(hash); if (!r) throw new Error("not found"); return r; },
    getContractEvents: async (a: { fromBlock: bigint }) => logs.filter((l) => (l.blockNumber as bigint) >= a.fromBlock),
    simulateContract: async (a: { args: unknown[]; value: bigint; account: Address }) => {
      const [slot] = a.args as [number];
      if (owners.has(Number(slot))) throw new Error("SlotTaken");
      return { request: { ...a } };
    },
  };
  const wallet = {
    get account() { return st.account; },
    getChainId: async () => st.chain,
    request: async ({ method, params }: { method: string; params?: unknown }) => {
      const ps = params as unknown[];
      if (method === "wallet_getCapabilities") {
        if (opts.atomic === "throw") throw new Error("Method not supported");
        return { "0x1": { atomic: { status: opts.atomic ?? "supported" } } };
      }
      if (method === "wallet_sendCalls") {
        batches++;
        const p = ps[0] as { atomicRequired: boolean; from: Address; chainId: string; calls: { to: Address; value: string; data: `0x${string}` }[] };
        expect(p.atomicRequired).toBe(true);
        expect(p.chainId).toBe("0x1");
        expect(p.calls.every((c) => c.to === C)).toBe(true);
        if (opts.rejectAt === batches) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        if (opts.hangSend) return new Promise(() => {}); // the page reloads before the wallet answers
        sent.push({ calls: p.calls.map((c) => ({ ...decode(c.data), value: BigInt(c.value) })) });
        const id = `batch-${batches}`;
        // atomic: all or nothing
        const snapshot = new Map(owners), before = logs.length;
        try {
          const ls = p.calls.map((c, i) => { if (opts.partial && i === 1) throw new Error("revert"); const d = decode(c.data); return buy(p.from, d.slot, d.kind, d.color, d.wish, d.ref, BigInt(c.value)); });
          results.set(id, { status: opts.callsStatus ?? 200, receipts: [{ logs: ls, status: "0x1" }] });
        } catch {
          owners.clear(); for (const [k, v] of snapshot) owners.set(k, v); logs.length = before;
          results.set(id, { status: 500, receipts: [] });
        }
        return { id };
      }
      if (method === "wallet_getCallsStatus") return results.get(ps[0] as string);
      throw new Error(`unexpected ${method}`);
    },
    writeContract: async (req: { args: unknown[]; value: bigint; account: Address }) => {
      txs++;
      if (opts.rejectAt === txs) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
      const [slot, kind, color, wish, ref] = req.args as [number, number, number, string, Address];
      sent.push({ calls: [{ slot, kind, color, wish, ref, value: req.value }] });
      const hash = `0x${txs.toString(16).padStart(64, "0")}` as Hash;
      const log = buy(req.account, slot, kind, color, wish, ref, req.value);
      receipts.set(hash, { status: "success", blockNumber: block, logs: [log] });
      return hash;
    },
  };
  const deps: Deps = { contract: C, abi, chainId: 1, client: client as never, wallet, salesCheck: async () => st.salesClosed, limits: LIMITS };
  return { deps, owners, logs, sent, st, buy, counts: () => ({ batches, txs }) };
}

const cartOf = (n: number, occupied = new Set<number>()) => resizeCart(EMPTY_CART, n, occupied, tpl, { rng }).cart;

/** Drive a whole run the way the page does: recheck, accept changes, send, check status. */
async function drive(w: ReturnType<typeof world>, run: Run, occupied = new Set<number>()) {
  const store = mem();
  const persist = (r: Run) => saveRun(r, store);
  for (let g = nextGroup(run); g; g = nextGroup(run)) {
    const rc = await recheckGroup(w.deps, run, g.n, occupied);
    if (rc.blocking) return { run, blocked: rc.blocking, store };
    if (rc.changes.length) run = await applyChanges(w.deps, run, g.n, rc.changes);
    run = await sendGroup(w.deps, run, g.n, persist);
    if (run.stopped) return { run, blocked: run.stopped, store };
    run = await checkGroup(w.deps, run, g.n, persist);
    if (run.stopped) return { run, blocked: run.stopped, store };
  }
  return { run, blocked: null, store };
}

describe("cart model", () => {
  it("offers the presets 1/5/10/25/50/100 and clamps to 1..100", () => {
    expect([...CART_PRESETS]).toEqual([1, 5, 10, 25, 50, 100]);
    expect(cartOf(0).items).toHaveLength(1);
    expect(cartOf(250).items).toHaveLength(100);
  });
  it("auto-picks 100 distinct free branches, never occupied or reserved", () => {
    const occupied = new Set(Array.from({ length: 5000 }, (_, i) => i * 2));
    const { cart } = resizeCart(EMPTY_CART, 100, occupied, tpl, { reserved: [1, 3], rng });
    const slots = cart.items.map((i) => i.slot);
    expect(new Set(slots).size).toBe(100);
    expect(slots.some((s) => occupied.has(s) || s === 1 || s === 3)).toBe(false);
  });
  it("keeps existing items when growing and trims when shrinking", () => {
    const five = cartOf(5);
    const ten = resizeCart(five, 10, new Set(), tpl, { rng }).cart;
    expect(ten.items.slice(0, 5)).toEqual(five.items);
    expect(resizeCart(ten, 3, new Set(), tpl).cart.items).toEqual(ten.items.slice(0, 3));
  });
  it("reports how many could not be placed on a nearly full tree", () => {
    const occupied = new Set(Array.from({ length: 9997 }, (_, i) => i));
    const r = resizeCart(EMPTY_CART, 5, occupied, tpl);
    expect(r.cart.items.map((i) => i.slot).sort()).toEqual([9997, 9998, 9999]);
    expect(r.short).toBe(2);
  });
  it("shuffles one item or all to other distinct free branches", () => {
    const c = cartOf(10);
    const s = shuffleItem(c, c.items[0].id, new Set(), { rng })!;
    expect(s.items[0].slot).not.toBe(c.items[0].slot);
    expect(new Set(s.items.map((i) => i.slot)).size).toBe(10);
    const all = shuffleAll(c, new Set(c.items.map((i) => i.slot)), { rng });
    expect(all.items.some((i, k) => i.slot === c.items[k].slot)).toBe(false);
    expect(new Set(all.items.map((i) => i.slot)).size).toBe(10);
  });
  it("validates wishes as 1-280 UTF-8 bytes, plus duplicates and taken slots", () => {
    let c: Cart = cartOf(4);
    c = { ...c, items: c.items.map((it, k) => ({ ...it, wish: ["", "é".repeat(140), "é".repeat(141), "ok"][k] })) };
    c.items[3].slot = c.items[2].slot;
    const p = cartProblems(c, new Set([c.items[1].slot]));
    expect(p.get(c.items[0].id)).toContain("wish-empty");
    expect(p.get(c.items[1].id)).toEqual(["slot-taken"]); // 280 bytes is fine
    expect(p.get(c.items[2].id)).toEqual(expect.arrayContaining(["wish-long", "slot-duplicate"]));
  });
  it("bulk fills type, colour and wish, optionally only empty wishes", () => {
    let c = cartOf(3);
    c = { ...c, items: c.items.map((it, k) => ({ ...it, wish: k === 0 ? "keep me" : "" })) };
    const f = bulkFill(c, { kind: 7, color: "#1f5fbf", wish: "Joy", onlyEmptyWishes: true });
    expect(f.items.map((i) => [i.kind, i.color, i.wish])).toEqual([[7, "#1f5fbf", "keep me"], [7, "#1f5fbf", "Joy"], [7, "#1f5fbf", "Joy"]]);
    expect(bulkFill(c, { wish: "All" }).items.every((i) => i.wish === "All" && i.kind === 1)).toBe(true);
  });
  it("totals the exact price per item", () => {
    const c = bulkFill(cartOf(3), {});
    c.items[1].kind = 7;
    expect(cartTotals(c, PRICES)!.total).toBe(PRICES[0] * 2n + PRICES[6]);
  });
  it("persists the cart and drops corrupt entries", () => {
    const s = mem(); const c = cartOf(5);
    saveCart(c, s);
    expect(loadCart(s)).toEqual(c);
    s.setItem("imd-tree-cart-v1", JSON.stringify({ items: [{ id: "c1", slot: 99999, kind: 1, color: "#000000", wish: "" }, c.items[0]], nextId: 2 }));
    expect(loadCart(s).items).toEqual([c.items[0]]);
    s.setItem("imd-tree-cart-v1", "{not json");
    expect(loadCart(s).items).toEqual([]);
  });
});

describe("grouping by simulated gas", () => {
  const items = (n: number, gas = 200_000n) => Array.from({ length: n }, () => ({ gas }));
  it("splits 100 atomic purchases into groups of at most 10 calls", () => {
    const g = planGroups(items(100), "atomic");
    expect(g).toHaveLength(10);
    expect(g.every((x) => x.items.length === 10)).toBe(true);
  });
  it("splits by the gas cap with margin before the call limit", () => {
    const g = planGroups(items(10, 3_000_000n), "atomic");
    // 3M + 25% = 3.75M (+10k) each: three fit under 12M
    expect(g.map((x) => x.items.length)).toEqual([3, 3, 3, 1]);
    expect(g.every((x) => x.gas <= LIMITS.maxGasPerGroup)).toBe(true);
  });
  it("makes one group per item in single mode and refuses an item above the cap", () => {
    expect(planGroups(items(7), "single")).toHaveLength(7);
    expect(() => planGroups(items(1, 20_000_000n), "atomic")).toThrow(/limit/);
  });
});

describe("wallet capability on chain 1", () => {
  it("uses atomic batches only for status supported", async () => {
    expect((await atomicSupport(world({ atomic: "supported" }).deps.wallet, BUYER)).atomic).toBe(true);
    expect((await atomicSupport(world({ atomic: "ready" }).deps.wallet, BUYER))).toEqual({ atomic: false, status: "ready" });
    expect((await atomicSupport(world({ atomic: "unsupported" }).deps.wallet, BUYER)).atomic).toBe(false);
    expect((await atomicSupport(world({ atomic: "throw" }).deps.wallet, BUYER)).atomic).toBe(false);
  });
});

describe("checkout", () => {
  it("buys 100 items in 10 atomic groups with exact ETH and the referrer on every call", async () => {
    const w = world();
    w.owners.set(9999, REF); // the referrer owns an ornament: eligible
    const cart = bulkFill(cartOf(100), { wish: "Snow for everyone" });
    cart.items.forEach((it, k) => { it.kind = (k % 7) + 1; });
    const run = await planRun(w.deps, { items: cart.items, prices: PRICES, referrer: REF, account: BUYER, mode: "atomic" });
    expect(run.groups).toHaveLength(10);
    expect(run.refEligible).toBe(true);
    const t = runTotals(run);
    expect(t.value).toBe(cart.items.reduce((a, i) => a + PRICES[i.kind - 1], 0n));
    expect(t.gasCost).toBe(t.gas * 2_000_000_000n);
    const res = await drive(w, run);
    expect(res.blocked).toBeNull();
    expect(runTotals(res.run).bought).toBe(100);
    expect(w.counts().batches).toBe(10);
    const calls = w.sent.flatMap((s) => s.calls);
    expect(calls).toHaveLength(100);
    expect(calls.every((c) => c.ref === REF && c.value === PRICES[c.kind - 1])).toBe(true);
    expect(calls.map((c) => c.color)).toEqual(cart.items.map((i) => hexToColor(i.color)));
    expect(new Set(calls.map((c) => c.slot)).size).toBe(100);
    expect(runBusy(res.run)).toBe(false);
    expect(loadRun(res.store)!.groups.every((g) => g.status === "confirmed")).toBe(true);
  });

  it("falls back to explicit single purchases, one transaction per item", async () => {
    const w = world({ atomic: "unsupported" });
    const a = await atomicSupport(w.deps.wallet, BUYER);
    const run = await planRun(w.deps, { items: cartOf(5).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: a.atomic ? "atomic" : "single" });
    expect(run.mode).toBe("single");
    const res = await drive(w, run);
    expect(res.blocked).toBeNull();
    expect(w.counts()).toEqual({ batches: 0, txs: 5 });
    expect(w.sent.every((s) => s.calls.length === 1 && s.calls[0].ref === ZERO)).toBe(true);
  });

  it("refuses to plan while sales are closed", async () => {
    const w = world(); w.st.salesClosed = "Sales closed. Waiting for the owner to open sales.";
    await expect(planRun(w.deps, { items: cartOf(2).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" })).rejects.toThrow(/Sales closed/);
  });

  it("stops on a wallet rejection, sends nothing more, and only resumes on an explicit review", async () => {
    const w = world({ rejectAt: 2 });
    const run0 = await planRun(w.deps, { items: cartOf(30).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    const res = await drive(w, run0);
    expect(res.blocked).toMatch(/rejected group 2/);
    expect(res.run.groups.map((g) => g.status)).toEqual(["confirmed", "rejected", "ready"]);
    expect(w.counts().batches).toBe(2);
    // the stopped run blocks every further group until the visitor clears it explicitly
    expect((await recheckGroup(w.deps, res.run, 2, new Set())).blocking).toMatch(/rejected/);
    expect((await recheckGroup(w.deps, res.run, 3, new Set())).blocking).toMatch(/rejected|Group 2/);
    const again = await drive(w, { ...res.run, stopped: undefined });
    expect(again.blocked).toBeNull();
    expect(runTotals(again.run).bought).toBe(30);
    expect(new Set(w.sent.flatMap((s) => s.calls.map((c) => c.slot))).size).toBe(30);
  });

  it("detects a slot taken between plan and send, proposes a free one, and needs it accepted", async () => {
    const w = world();
    const cart = cartOf(10);
    const run = await planRun(w.deps, { items: cart.items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    const stolen = cart.items[4].slot;
    w.buy(OTHER, stolen, 1, 0, "mine", ZERO, PRICES[0]);
    const rc = await recheckGroup(w.deps, run, 1, new Set());
    expect(rc.blocking).toBeNull();
    expect(rc.changes).toEqual([{ type: "slot", itemId: cart.items[4].id, from: stolen, to: expect.any(Number) }]);
    const to = (rc.changes[0] as { to: number }).to;
    expect(cart.items.some((i) => i.slot === to)).toBe(false);
    const applied = await applyChanges(w.deps, run, 1, rc.changes);
    const sent = await sendGroup(w.deps, applied, 1, () => {});
    const done = await checkGroup(w.deps, sent, 1, () => {});
    expect(done.groups[0].status).toBe("confirmed");
    expect(w.owners.get(stolen)).toBe(OTHER);
    expect(w.owners.get(to)).toBe(BUYER);
  });

  it("drops an item whose slot already holds the buyer's ornament instead of buying twice", async () => {
    const w = world();
    const cart = cartOf(3);
    const run = await planRun(w.deps, { items: cart.items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    w.buy(BUYER, cart.items[0].slot, 1, 0, "x", ZERO, PRICES[0]);
    const rc = await recheckGroup(w.deps, run, 1, new Set());
    expect(rc.changes).toEqual([{ type: "already-yours", itemId: cart.items[0].id, slot: cart.items[0].slot }]);
    const applied = await applyChanges(w.deps, run, 1, rc.changes);
    expect(applied.groups[0].items).toHaveLength(2);
  });

  it("reports a referrer that became eligible, and never counts self-referral", async () => {
    const w = world();
    const run = await planRun(w.deps, { items: cartOf(12).items, prices: PRICES, referrer: REF, account: BUYER, mode: "atomic" });
    expect(run.refEligible).toBe(false);
    w.buy(REF, 9998, 1, 0, "ref buys", ZERO, PRICES[0]);
    const rc = await recheckGroup(w.deps, run, 1, new Set());
    expect(rc.changes).toEqual([{ type: "referrer", eligible: true }]);
    expect((await applyChanges(w.deps, run, 1, rc.changes)).refEligible).toBe(true);
    const self = await planRun(w.deps, { items: cartOf(1).items, prices: PRICES, referrer: BUYER, account: BUYER, mode: "atomic" });
    expect(self.refEligible).toBe(false);
  });

  it("blocks a group when the account or network changed", async () => {
    const w = world();
    const run = await planRun(w.deps, { items: cartOf(2).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    w.st.account = OTHER;
    expect((await recheckGroup(w.deps, run, 1, new Set())).blocking).toMatch(/account changed/);
    w.st.account = BUYER; w.st.chain = 8453;
    expect((await recheckGroup(w.deps, run, 1, new Set())).blocking).toMatch(/mainnet/);
    await expect(sendGroup(w.deps, run, 1, () => {})).rejects.toThrow(/mainnet/);
    w.st.chain = 1; w.st.salesClosed = "Sales ended at 2027-01-01 00:00 UTC.";
    expect((await recheckGroup(w.deps, run, 1, new Set())).blocking).toMatch(/Sales ended/);
  });

  it("after a reload mid-send, resolves the group from purchase events and never sends it again", async () => {
    const w = world({ hangSend: true });
    const store = mem();
    const run = await planRun(w.deps, { items: cartOf(4).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    void sendGroup(w.deps, run, 1, (r) => saveRun(r, store)); // never resolves: the tab closes here
    await new Promise((r) => setTimeout(r, 10));
    const reloaded = loadRun(store)!;
    expect(reloaded.groups[0].status).toBe("sending");
    expect(runBusy(reloaded)).toBe(true);
    await expect(sendGroup(w.deps, reloaded, 1, () => {})).rejects.toThrow(/cannot be sent/);
    // nothing reached the chain: the group is unknown until the visitor checks their wallet
    const unknown = await checkGroup(w.deps, reloaded, 1, (r) => saveRun(r, store));
    expect(unknown.groups[0].status).toBe("unknown");
    expect((await recheckGroup(w.deps, unknown, 2, new Set())).blocking).toBeTruthy();
    // the wallet did send it after all: events confirm it, so "not sent" is refused
    for (const it of reloaded.groups[0].items) w.buy(BUYER, it.slot, it.kind, hexToColor(it.color), it.wish, ZERO, BigInt(it.value));
    const resolved = await markNotSent(w.deps, unknown, 1, () => {});
    expect(resolved.groups[0].status).toBe("confirmed");
  });

  it("lets the visitor mark an unknown group not sent only when the chain shows none of it", async () => {
    const w = world({ hangSend: true });
    const store = mem();
    const run = await planRun(w.deps, { items: cartOf(2).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    void sendGroup(w.deps, run, 1, (r) => saveRun(r, store));
    await new Promise((r) => setTimeout(r, 10));
    const unknown = await checkGroup(w.deps, loadRun(store)!, 1, () => {});
    const ready = await markNotSent(w.deps, unknown, 1, () => {});
    expect(ready.groups[0].status).toBe("ready");
    expect(ready.stopped).toBeUndefined();
  });

  it("stops on a reverted batch (status 500) and puts only unbought items back", async () => {
    const w = world({ partial: true });
    const cart = cartOf(15);
    const run = await planRun(w.deps, { items: cart.items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    const res = await drive(w, run);
    expect(res.blocked).toMatch(/reverted onchain/);
    expect(res.run.groups[0].status).toBe("failed");
    expect(remainingItems(res.run)).toHaveLength(15);
    expect(w.owners.size).toBe(0);
  });

  it("stops when the wallet confirms a batch without every purchase event", async () => {
    const w = world({ callsStatus: 200 });
    const run = await planRun(w.deps, { items: cartOf(3).items, prices: PRICES, referrer: ZERO, account: BUYER, mode: "atomic" });
    const sent = await sendGroup(w.deps, run, 1, () => {});
    w.logs.splice(1, 1); // one event missing from what the chain returns
    const g = sent.groups[0];
    const r2 = await checkGroup({ ...w.deps, wallet: { ...w.deps.wallet, account: BUYER, request: async () => ({ status: 200, receipts: [{ logs: w.logs }] }) } }, sent, 1, () => {});
    expect(r2.groups[0].status).toBe("failed");
    expect(r2.groups[0].bought).toHaveLength(2);
    expect(remainingItems(r2).map((i) => i.slot)).toEqual(g.items.filter((i) => !r2.groups[0].bought.includes(i.slot)).map((i) => i.slot));
  });
});
