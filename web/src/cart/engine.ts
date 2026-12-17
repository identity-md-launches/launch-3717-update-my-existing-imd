// Cart checkout: direct V4 buy() calls from the connected buyer, never through a router or an account
// upgrade. Atomic EIP-5792 batches (wallet_sendCalls, atomicRequired: true) only when
// wallet_getCapabilities reports atomic "supported" on chain 1; otherwise one explicit transaction per
// item. Every group is rechecked (account, chain, sales, slots, referrer) and confirmed by the
// visitor; progress is persisted so a reload resumes tracking and never sends anything twice.
import { encodeFunctionData, parseEventLogs, type Abi, type Address, type Hash, type Hex } from "viem";
import { ZERO } from "../lib";
import { randomFreeSlot } from "../ui/placement";
import { hexToColor } from "../lib";
import { LIMITS, planGroups, type CartItem, type Limits } from "./model";

export const RUN_KEY = "imd-tree-cart-run-v1";
export const MAINNET_HEX = "0x1";

export interface RunItem { id: string; slot: number; kind: number; color: string; wish: string; value: string; gas: string }
export type GroupStatus = "ready" | "sending" | "submitted" | "confirmed" | "failed" | "rejected" | "unknown";
export interface RunGroup {
  n: number; items: RunItem[]; gas: string; status: GroupStatus;
  callsId?: string; txHash?: Hash; fromBlock?: string; bought: number[]; message?: string;
}
export interface Run {
  v: 1; id: string; account: Address; chainId: number; contract: Address; mode: "atomic" | "single";
  referrer: Address; refEligible: boolean; maxFeePerGas: string; createdAt: number; groups: RunGroup[]; stopped?: string;
}

/** The narrow slice of a viem PublicClient the engine uses, so tests can stand in for the chain. */
export interface ChainReader {
  readContract(a: unknown): Promise<unknown>;
  estimateGas(a: unknown): Promise<bigint>;
  estimateFeesPerGas(): Promise<{ maxFeePerGas?: bigint; gasPrice?: bigint }>;
  getBlockNumber(a?: unknown): Promise<bigint>;
  getChainId(): Promise<number>;
  getTransactionReceipt(a: { hash: Hash }): Promise<{ status: "success" | "reverted"; blockNumber: bigint; logs: unknown[] }>;
  getContractEvents(a: unknown): Promise<unknown[]>;
  simulateContract(a: unknown): Promise<{ request: unknown }>;
}
export interface WalletLike {
  account?: Address;
  getChainId(): Promise<number>;
  request(a: { method: string; params?: unknown }): Promise<unknown>;
  writeContract(req: unknown): Promise<Hash>;
}
export interface Deps {
  contract: Address; abi: Abi; chainId: number;
  client: ChainReader; wallet: WalletLike;
  /** Null when this site may dispatch buy() against current contract state; otherwise why not. */
  salesCheck(): Promise<string | null>;
  limits?: Limits;
}

// ---------------------------------------------------------------- persistence

export function loadRun(storage: Pick<Storage, "getItem"> = localStorage): Run | null {
  try {
    const raw = storage.getItem(RUN_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Run;
    if (r?.v !== 1 || !Array.isArray(r.groups) || !/^0x[0-9a-fA-F]{40}$/.test(r.account)) return null;
    return r;
  } catch { return null; }
}
export function saveRun(r: Run | null, storage: Pick<Storage, "setItem" | "removeItem"> = localStorage) {
  try { if (r) storage.setItem(RUN_KEY, JSON.stringify(r)); else storage.removeItem(RUN_KEY); } catch { /* memory only */ }
}

// ---------------------------------------------------------------- capability

export type Atomic = { atomic: boolean; status: string };
/**
 * wallet_getCapabilities for chain 1. Atomic batching is used only when the wallet reports
 * atomic.status "supported". "ready" means the wallet would first upgrade the account (EIP-7702),
 * which this site does not ask for; any error or missing entry means single purchases.
 */
export async function atomicSupport(wallet: WalletLike, account: Address): Promise<Atomic> {
  try {
    const caps = (await wallet.request({ method: "wallet_getCapabilities", params: [account, [MAINNET_HEX]] })) as Record<string, { atomic?: { status?: string } }> | null;
    const status = caps?.[MAINNET_HEX]?.atomic?.status ?? caps?.["1"]?.atomic?.status ?? "not reported";
    return { atomic: status === "supported", status };
  } catch (e) {
    return { atomic: false, status: `unavailable (${(e as Error)?.message?.split("\n")[0] ?? "error"})` };
  }
}

// ---------------------------------------------------------------- helpers

export const buyArgs = (it: Pick<RunItem, "slot" | "kind" | "color" | "wish">, referrer: Address) =>
  [it.slot, it.kind, hexToColor(it.color), it.wish, referrer] as const;
export const buyData = (abi: Abi, it: Pick<RunItem, "slot" | "kind" | "color" | "wish">, referrer: Address) =>
  encodeFunctionData({ abi, functionName: "buy", args: buyArgs(it, referrer) as unknown as readonly unknown[] });

async function refEligible(d: Deps, referrer: Address, buyer: Address, blockNumber?: bigint): Promise<boolean> {
  if (referrer === ZERO || referrer.toLowerCase() === buyer.toLowerCase()) return false;
  const owned = (await d.client.readContract({ address: d.contract, abi: d.abi, functionName: "slotsOf", args: [referrer], ...(blockNumber != null ? { blockNumber } : {}) })) as readonly number[];
  return owned.length > 0;
}

async function slotOwner(d: Deps, slot: number): Promise<Address> {
  const o = (await d.client.readContract({ address: d.contract, abi: d.abi, functionName: "ornaments", args: [slot] })) as readonly [Address];
  return o[0];
}

const isRejection = (e: unknown) => {
  let cur: unknown = e;
  for (let i = 0; cur && i < 8; i++) {
    const x = cur as { code?: number; name?: string; cause?: unknown };
    if (x.code === 4001 || x.name === "UserRejectedRequestError") return true;
    cur = x.cause;
  }
  return false;
};
const msg = (e: unknown) => {
  const x = e as { shortMessage?: string; message?: string };
  return (x?.shortMessage ?? x?.message ?? String(e)).split("\n")[0];
};

/** Account and chain of the wallet right now, against the run. Null when they match. */
async function walletMismatch(d: Deps, run: Run): Promise<string | null> {
  if (!d.wallet.account || d.wallet.account.toLowerCase() !== run.account.toLowerCase())
    return "The connected account changed. Reconnect the account that planned this cart.";
  const [w, c] = await Promise.all([d.wallet.getChainId(), d.client.getChainId()]);
  if (w !== d.chainId || c !== d.chainId || run.chainId !== d.chainId) return "Switch the wallet to Ethereum mainnet.";
  if (run.contract.toLowerCase() !== d.contract.toLowerCase()) return "This cart was planned for another contract.";
  return null;
}

// ---------------------------------------------------------------- plan

export interface PlanInput { items: CartItem[]; prices: readonly bigint[]; referrer: Address; account: Address; mode: "atomic" | "single" }
/**
 * Simulate each purchase from the buyer with its exact ETH (eth_estimateGas reverts with the
 * contract's reason when it would fail), add the margin, and split into groups. Nothing is signed.
 */
export async function planRun(d: Deps, p: PlanInput, onProgress?: (done: number, total: number) => void): Promise<Run> {
  const why = await d.salesCheck();
  if (why) throw new Error(why);
  if ((await d.client.getChainId()) !== d.chainId) throw new Error("The RPC is not Ethereum mainnet.");
  const eligible = await refEligible(d, p.referrer, p.account);
  const priced = p.items.map((i) => ({ ...i, value: p.prices[i.kind - 1] }));
  const out: (RunItem & { gasN: bigint })[] = [];
  let done = 0;
  // a few at a time: public RPCs rate-limit bursts of 100
  for (let k = 0; k < priced.length; k += 5) {
    const chunk = priced.slice(k, k + 5);
    const gas = await Promise.all(chunk.map((i) => d.client.estimateGas({
      account: p.account, to: d.contract, value: i.value, data: buyData(d.abi, i, p.referrer),
    })));
    chunk.forEach((i, j) => out.push({ id: i.id, slot: i.slot, kind: i.kind, color: i.color, wish: i.wish, value: i.value.toString(), gas: gas[j].toString(), gasN: gas[j] }));
    done += chunk.length; onProgress?.(done, priced.length);
  }
  const fees = await d.client.estimateFeesPerGas();
  const groups = planGroups(out.map((o) => ({ ...o, gas: o.gasN })), p.mode, d.limits ?? LIMITS);
  return {
    v: 1, id: `run-${Date.now().toString(36)}`, account: p.account, chainId: d.chainId, contract: d.contract, mode: p.mode,
    referrer: p.referrer, refEligible: eligible, maxFeePerGas: String(fees.maxFeePerGas ?? fees.gasPrice ?? 0n), createdAt: Date.now(),
    groups: groups.map((g, n) => ({ n: n + 1, gas: g.gas.toString(), status: "ready", bought: [], items: g.items.map(({ gasN: _g, ...r }) => ({ ...r, gas: String(r.gas) })) })),
  };
}

export const runTotals = (r: Run) => {
  let value = 0n, gas = 0n, bought = 0, items = 0;
  for (const g of r.groups) { gas += BigInt(g.gas); for (const i of g.items) { value += BigInt(i.value); items++; } bought += g.bought.length; }
  return { value, gas, gasCost: gas * BigInt(r.maxFeePerGas), bought, items };
};

/** The group the visitor may act on next: the first not confirmed. Null when all are done. */
export const nextGroup = (r: Run) => r.groups.find((g) => g.status !== "confirmed") ?? null;

// ---------------------------------------------------------------- recheck

export type Change =
  | { type: "slot"; itemId: string; from: number; to: number }
  | { type: "slot-unavailable"; itemId: string; from: number }
  | { type: "already-yours"; itemId: string; slot: number }
  | { type: "referrer"; eligible: boolean };
export interface Recheck { blocking: string | null; changes: Change[] }

/**
 * Before a group is signed: the same account and chain, sales still open for this site, every
 * slot still free (a taken one gets a proposed free replacement), and the referrer's eligibility.
 * Earlier groups must be confirmed. Changes are returned for the visitor to confirm; nothing is applied.
 */
export async function recheckGroup(d: Deps, run: Run, n: number, occupied: ReadonlySet<number>): Promise<Recheck> {
  const g = run.groups.find((x) => x.n === n);
  if (!g) return { blocking: "Unknown group.", changes: [] };
  if (run.stopped) return { blocking: run.stopped, changes: [] };
  const before = run.groups.filter((x) => x.n < n && x.status !== "confirmed");
  if (before.length) return { blocking: `Group ${before[0].n} is not confirmed yet.`, changes: [] };
  if (!["ready", "rejected"].includes(g.status)) return { blocking: `Group ${n} was already sent.`, changes: [] };
  const w = await walletMismatch(d, run);
  if (w) return { blocking: w, changes: [] };
  const why = await d.salesCheck();
  if (why) return { blocking: why, changes: [] };
  const changes: Change[] = [];
  const owners = await Promise.all(g.items.map((i) => slotOwner(d, i.slot)));
  const used = new Set<number>([...occupied, ...run.groups.flatMap((x) => x.items.map((i) => i.slot))]);
  g.items.forEach((i, k) => {
    const o = owners[k];
    if (o === ZERO) return;
    used.add(i.slot);
    if (o.toLowerCase() === run.account.toLowerCase()) { changes.push({ type: "already-yours", itemId: i.id, slot: i.slot }); return; }
    const to = randomFreeSlot(used);
    if (to == null) changes.push({ type: "slot-unavailable", itemId: i.id, from: i.slot });
    else { used.add(to); changes.push({ type: "slot", itemId: i.id, from: i.slot, to }); }
  });
  if (changes.some((c) => c.type === "slot-unavailable")) return { blocking: "No free branch is left for some items.", changes };
  if (run.referrer !== ZERO) {
    const now = await refEligible(d, run.referrer, run.account);
    if (now !== run.refEligible) changes.push({ type: "referrer", eligible: now });
  }
  return { blocking: null, changes };
}

/** Apply confirmed changes: new slots (fresh slots need a new gas simulation, done here), dropped already-owned items, new split. */
export async function applyChanges(d: Deps, run: Run, n: number, changes: Change[]): Promise<Run> {
  const groups = await Promise.all(run.groups.map(async (g) => {
    if (g.n !== n) return g;
    let items = g.items;
    for (const c of changes) {
      if (c.type === "slot") items = items.map((i) => (i.id === c.itemId ? { ...i, slot: c.to } : i));
      if (c.type === "already-yours") items = items.filter((i) => i.id !== c.itemId);
    }
    return { ...g, items };
  }));
  const ref = changes.find((c): c is Extract<Change, { type: "referrer" }> => c.type === "referrer");
  let out: Run = { ...run, groups, refEligible: ref ? ref.eligible : run.refEligible };
  // re-simulate the changed group so its gas stays a real estimate
  const g = out.groups.find((x) => x.n === n)!;
  if (changes.some((c) => c.type === "slot" || c.type === "already-yours")) {
    const gas = await Promise.all(g.items.map((i) => d.client.estimateGas({ account: run.account, to: d.contract, value: BigInt(i.value), data: buyData(d.abi, i, run.referrer) })));
    const items = g.items.map((i, k) => ({ ...i, gas: gas[k].toString() }));
    const regrouped = planGroups(items.map((i) => ({ ...i, gas: BigInt(i.gas) })), run.mode, d.limits ?? LIMITS);
    if (regrouped.length > 1) throw new Error("The rechecked group no longer fits one transaction. Plan the cart again.");
    out = { ...out, groups: out.groups.map((x) => (x.n === n ? { ...x, items, gas: (regrouped[0]?.gas ?? 0n).toString() } : x)) };
  }
  return out;
}

// ---------------------------------------------------------------- send

/**
 * Send one group, once. The group is saved as "sending" (with the block to scan from) before the
 * wallet is asked, so a reload in the middle never sends it again: it resumes as "unknown" and is
 * resolved from chain events. A rejection or error stops the run; nothing is retried automatically.
 */
export async function sendGroup(d: Deps, run: Run, n: number, persist: (r: Run) => void): Promise<Run> {
  const g = run.groups.find((x) => x.n === n);
  if (!g || !["ready", "rejected"].includes(g.status)) throw new Error("This group cannot be sent.");
  const w = await walletMismatch(d, run);
  if (w) throw new Error(w);
  if (g.items.length === 0) return setGroup(run, n, { status: "confirmed", message: "Nothing left to buy in this group." }, persist);
  const fromBlock = (await d.client.getBlockNumber({ cacheTime: 0 })).toString();
  let cur = setGroup({ ...run, stopped: undefined }, n, { status: "sending", fromBlock, message: undefined }, persist);
  try {
    if (run.mode === "atomic") {
      const res = (await d.wallet.request({
        method: "wallet_sendCalls",
        params: [{
          version: "2.0.0", chainId: MAINNET_HEX, from: run.account, atomicRequired: true,
          calls: g.items.map((i) => ({ to: d.contract, value: `0x${BigInt(i.value).toString(16)}`, data: buyData(d.abi, i, run.referrer) as Hex })),
        }],
      })) as { id?: string } | string;
      const id = typeof res === "string" ? res : res?.id;
      if (!id) throw new Error("The wallet returned no batch id.");
      cur = setGroup(cur, n, { status: "submitted", callsId: id }, persist);
    } else {
      const i = g.items[0];
      const { request } = await d.client.simulateContract({
        address: d.contract, abi: d.abi, functionName: "buy", args: buyArgs(i, run.referrer), value: BigInt(i.value), account: run.account,
      });
      const hash = await d.wallet.writeContract(request);
      cur = setGroup(cur, n, { status: "submitted", txHash: hash }, persist);
    }
    return cur;
  } catch (e) {
    const rejected = isRejection(e);
    const text = rejected ? `You rejected group ${n} in your wallet. Nothing was sent.` : `Group ${n} was not sent: ${msg(e)}`;
    return setGroup({ ...cur, stopped: text }, n, { status: rejected ? "rejected" : "failed", message: text }, persist);
  }
}

function setGroup(run: Run, n: number, patch: Partial<RunGroup>, persist: (r: Run) => void): Run {
  const next = { ...run, groups: run.groups.map((g) => (g.n === n ? { ...g, ...patch } : g)) };
  persist(next);
  return next;
}

// ---------------------------------------------------------------- status

/** OrnamentBought events by this buyer for these slots in the logs given, from this contract only. */
export function boughtSlots(d: Pick<Deps, "abi" | "contract">, logs: unknown[], buyer: Address, slots: number[]): number[] {
  const mine = (logs as { address?: string }[]).filter((l) => l.address?.toLowerCase() === d.contract.toLowerCase());
  const parsed = parseEventLogs({ abi: d.abi, logs: mine as never, eventName: "OrnamentBought" as never }) as unknown as { args: { slot: number | bigint; buyer: Address } }[];
  const want = new Set(slots);
  const out = new Set<number>();
  for (const l of parsed) if (l.args.buyer.toLowerCase() === buyer.toLowerCase() && want.has(Number(l.args.slot))) out.add(Number(l.args.slot));
  return [...out].sort((a, b) => a - b);
}

/**
 * Where a sent group stands: wallet_getCallsStatus for a batch, the receipt for a single purchase,
 * and in every case the confirmed OrnamentBought events of this buyer. A group is confirmed only
 * when every one of its slots has such an event; anything less stops the run.
 */
export async function checkGroup(d: Deps, run: Run, n: number, persist: (r: Run) => void): Promise<Run> {
  const g = run.groups.find((x) => x.n === n);
  if (!g || !["submitted", "sending", "unknown"].includes(g.status)) return run;
  const slots = g.items.map((i) => i.slot);
  const finish = (bought: number[], ok: string, failText?: string) => {
    if (bought.length === slots.length) return setGroup(run, n, { status: "confirmed", bought, message: ok }, persist);
    const text = failText ?? `Group ${n}: ${bought.length} of ${slots.length} purchases confirmed.`;
    return setGroup({ ...run, stopped: text }, n, { status: "failed", bought, message: text }, persist);
  };
  if (g.status === "submitted" && g.callsId) {
    let st: { status?: number; receipts?: { logs?: unknown[]; status?: string; blockNumber?: string }[] };
    try { st = (await d.wallet.request({ method: "wallet_getCallsStatus", params: [g.callsId] })) as typeof st; }
    catch { return scanEvents(d, run, n, persist); }
    const code = Number(st?.status);
    if (code === 100 || !code) return run;
    const logs = (st.receipts ?? []).flatMap((r) => r.logs ?? []);
    const bought = boughtSlots(d, logs, run.account, slots);
    if (code === 200) return finish(bought, `Group ${n} confirmed: ${bought.length} ornaments.`, `Group ${n} confirmed by the wallet, but only ${bought.length} of ${slots.length} purchase events were found. Stopped.`);
    const why = code === 400 ? "the wallet did not submit it" : code === 500 ? "it reverted onchain; nothing in it was bought" : code === 600 ? "it partly reverted" : `status ${code}`;
    return finish(bought, "", `Group ${n} failed: ${why}.`);
  }
  if (g.status === "submitted" && g.txHash) {
    let rc: Awaited<ReturnType<ChainReader["getTransactionReceipt"]>>;
    try { rc = await d.client.getTransactionReceipt({ hash: g.txHash }); } catch { return scanEvents(d, run, n, persist); }
    if (!rc) return run;
    if (rc.status !== "success") return finish([], "", `Group ${n} reverted in block ${rc.blockNumber}. Nothing in it was bought.`);
    return finish(boughtSlots(d, rc.logs, run.account, slots), `Slot ${slots[0]} confirmed.`);
  }
  return scanEvents(d, run, n, persist);
}

/** A group whose wallet status or receipt is unknown (a reload mid-send, a dropped hash): read the chain's purchase events. */
export async function scanEvents(d: Deps, run: Run, n: number, persist: (r: Run) => void): Promise<Run> {
  const g = run.groups.find((x) => x.n === n)!;
  const slots = g.items.map((i) => i.slot);
  const fromBlock = BigInt(g.fromBlock ?? "0");
  const logs = await d.client.getContractEvents({ address: d.contract, abi: d.abi, eventName: "OrnamentBought", args: { buyer: run.account }, fromBlock, toBlock: "latest" });
  const bought = boughtSlots(d, logs, run.account, slots);
  if (bought.length === slots.length) return setGroup(run, n, { status: "confirmed", bought, message: `Group ${n} confirmed from purchase events.` }, persist);
  if (g.status === "submitted") return run; // still pending: keep waiting on the wallet or receipt
  const text = bought.length
    ? `Group ${n}: ${bought.length} of ${slots.length} purchases found onchain. Stopped; check your wallet.`
    : `Group ${n}: no purchase found onchain yet. Check your wallet's activity before doing anything else.`;
  return setGroup({ ...run, stopped: text }, n, { status: "unknown", bought, message: text }, persist);
}

/**
 * The visitor's explicit decision, after checking their wallet, that an unknown group was never
 * sent. Allowed only when the chain shows none of its purchases and its slots are still free.
 */
export async function markNotSent(d: Deps, run: Run, n: number, persist: (r: Run) => void): Promise<Run> {
  const g = run.groups.find((x) => x.n === n);
  if (!g || g.status !== "unknown") throw new Error("Only an unknown group can be marked as not sent.");
  const scanned = await scanEvents(d, run, n, () => {});
  const sg = scanned.groups.find((x) => x.n === n)!;
  if (sg.status === "confirmed" || sg.bought.length) { persist(scanned); return scanned; }
  return setGroup({ ...run, stopped: undefined }, n, { status: "ready", callsId: undefined, txHash: undefined, message: "Marked as not sent. Review and confirm it again to send it." }, persist);
}

/** After a stop: keep confirmed groups and turn every unbought item back into cart items to plan again. */
export function remainingItems(run: Run): CartItem[] {
  return run.groups.flatMap((g) => g.items.filter((i) => !g.bought.includes(i.slot)))
    .map(({ id, slot, kind, color, wish }) => ({ id, slot, kind, color, wish }));
}
/** A run with a group in flight or unresolved may not be discarded or replanned. */
export const runBusy = (r: Run | null) => !!r && r.groups.some((g) => g.status === "sending" || g.status === "submitted" || g.status === "unknown");
