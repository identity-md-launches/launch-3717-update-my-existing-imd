// Several ornaments at once: build the cart, edit each item, then buy in rechecked, confirmed groups.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address, PublicClient, WalletClient } from "viem";
import { KINDS, type Runtime } from "../config";
import { readTree, type TreeState } from "../chain";
import { canDispatch, closedReason } from "../release";
import { V4 } from "../launch";
import { explainError, formatEth, short, utf8Bytes, validAddress, ZERO } from "../lib";
import { OrnamentIcon } from "../ui/OrnamentIcon";
import { SWATCHES } from "../swatches";
import {
  bulkFill, CART_MAX, CART_PRESETS, cartProblems, cartTotals, PROBLEM_TEXT, removeItem, resizeCart, shuffleAll, shuffleItem, updateItem,
  WISH_MAX_BYTES, LIMITS, type Cart, type CartItem,
} from "./model";
import {
  applyChanges, atomicSupport, checkGroup, markNotSent, nextGroup, planRun, recheckGroup, remainingItems, runBusy, runTotals, saveRun, sendGroup,
  type Atomic, type Change, type Deps, type Run, type RunGroup,
} from "./engine";

export interface CartProps {
  rt: Runtime; client: PublicClient; wallet?: WalletClient; tree: TreeState | null; fixture: boolean;
  ready: boolean; isConnected: boolean; wrongChain: boolean; address?: Address; busy: boolean;
  occupied: ReadonlySet<number>; reserved: (number | null)[]; placementReady: boolean;
  cart: Cart; setCart: (c: Cart | ((c: Cart) => Cart)) => void;
  run: Run | null; setRun: (r: Run | null) => void;
  template: { kind: number; color: string; wish: string }; referrer: string; refOk: boolean;
  preview: (it: CartItem | null) => void; choose: (id: string) => void; picking: boolean; onBought: () => void;
}

const statusText: Record<RunGroup["status"], string> = {
  ready: "Not sent", sending: "Waiting for your wallet", submitted: "Sent, waiting for confirmation", confirmed: "Confirmed",
  failed: "Failed", rejected: "Rejected in wallet", unknown: "Unknown, check your wallet",
};

export function CartPanel(p: CartProps) {
  const { cart, setCart, run, setRun } = p;
  const items = cart.items;
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [countText, setCountText] = useState(String(items.length || 1));
  useEffect(() => { setCountText(String(items.length || 1)); }, [items.length]);
  const problems = useMemo(() => cartProblems(cart, p.occupied), [cart, p.occupied]);
  const totals = cartTotals(cart, p.tree?.prices);
  const persist = useCallback((r: Run | null) => { saveRun(r); setRun(r); }, [setRun]);
  const latestRun = useRef(run);
  latestRun.current = run;

  const resize = (n: number) => {
    if (!p.placementReady) return;
    const { cart: next, short: left } = resizeCart(cart, n, p.occupied, p.template, { reserved: p.reserved });
    setCart(next);
    setNote(left ? `Only ${next.items.length} free branches were left; ${left} item${left === 1 ? "" : "s"} could not be added.` : `${next.items.length} item${next.items.length === 1 ? "" : "s"} on distinct free branches.`);
    if (editing && !next.items.some((i) => i.id === editing)) setEditing(null);
  };

  // ---------- checkout ----------
  const deps = useMemo<Deps | null>(() => {
    if (!p.wallet?.account) return null;
    const w = p.wallet;
    return {
      contract: p.rt.address, abi: p.rt.abi, chainId: p.rt.chain.id, client: p.client as never,
      wallet: {
        account: w.account!.address, getChainId: () => w.getChainId(),
        request: (a) => (w.request as (x: unknown) => Promise<unknown>)(a),
        writeContract: (req) => w.writeContract(req as never),
      },
      salesCheck: async () => {
        if (p.rt.address.toLowerCase() !== V4 || p.rt.chain.id !== 1) return "Use Ethereum mainnet and the verified V4 contract.";
        const t = await readTree(p.client, p.rt);
        return canDispatch("buy", false, p.rt.manifest.release, t) && t.salesOpen ? null : closedReason(t, p.rt.manifest.release) ?? "Sales are closed.";
      },
    };
  }, [p.wallet, p.client, p.rt]);

  const [atomic, setAtomic] = useState<Atomic | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [review, setReview] = useState<{ n: number; changes: Change[]; accepted: boolean } | null>(null);
  const [working, setWorking] = useState("");
  const [balance, setBalance] = useState<bigint | null>(null);
  /** True while this tab is waiting on the wallet for a group; a "sending" group without it is a reload mid-send. */
  const sendingNow = useRef(false);

  const salesClosed = p.fixture || !p.tree || !canDispatch("buy", false, p.rt.manifest.release, p.tree) || !p.tree.salesOpen;
  const closedNote = p.fixture ? "Fixture view: purchases are off." : closedReason(p.tree, p.rt.manifest.release) ?? "Sales are closed.";
  const planReason = [
    [items.length === 0, "Add at least one ornament."],
    [problems.size > 0, `Fix ${problems.size} item${problems.size === 1 ? "" : "s"} marked below.`],
    [!p.refOk, "Fix or remove the referrer in single mode's Advanced section."],
    [!p.isConnected, "Connect a wallet to plan the purchase."],
    [p.wrongChain, `Switch your wallet to ${p.rt.chain.name}.`],
    [!p.ready || !deps, "Waiting for the wallet…"],
    [p.busy, "Another transaction is in progress."],
  ].find(([bad]) => bad)?.[1] as string | undefined;

  const plan = async () => {
    if (!deps || !p.address || !p.tree || planReason || salesClosed || runBusy(run)) return;
    setErr(""); setReview(null); setPlanning("Checking wallet capabilities on Ethereum…");
    try {
      const a = await atomicSupport(deps.wallet, p.address);
      setAtomic(a);
      const ref = p.referrer && validAddress(p.referrer) ? (p.referrer as Address) : ZERO;
      const r = await planRun(deps, { items, prices: p.tree.prices, referrer: ref, account: p.address, mode: a.atomic ? "atomic" : "single" },
        (d, t) => setPlanning(`Simulating purchases: ${d} of ${t}`));
      persist(r);
      setBalance(await p.client.getBalance({ address: p.address }).catch(() => null));
    } catch (e) { setErr(explainError(e)); }
    setPlanning(null);
  };

  const startReview = async (n: number) => {
    if (!deps || !run) return;
    setErr(""); setWorking(`Rechecking group ${n}: account, network, sales, branches and referrer…`);
    try {
      const base = run.stopped && run.groups.find((g) => g.n === n)?.status === "rejected" ? { ...run, stopped: undefined } : run;
      const rc = await recheckGroup(deps, base, n, p.occupied);
      if (rc.blocking) setErr(rc.blocking);
      else { if (base !== run) persist(base); setReview({ n, changes: rc.changes, accepted: rc.changes.length === 0 }); }
    } catch (e) { setErr(explainError(e)); }
    setWorking("");
  };
  const acceptChanges = async () => {
    if (!deps || !run || !review) return;
    setWorking("Applying the changes and simulating again…");
    try { persist(await applyChanges(deps, run, review.n, review.changes)); setReview({ ...review, changes: [], accepted: true }); }
    catch (e) { setErr(explainError(e)); setReview(null); }
    setWorking("");
  };
  const confirmSend = async () => {
    if (!deps || !run || !review?.accepted || p.busy) return;
    const n = review.n;
    setReview(null); setErr(""); setWorking(run.mode === "atomic" ? `Confirm group ${n} in your wallet.` : "Confirm this purchase in your wallet.");
    try {
      // a last recheck right before the wallet prompt; any new change goes back to review
      const rc = await recheckGroup(deps, run, n, p.occupied);
      if (rc.blocking) { setErr(rc.blocking); setWorking(""); return; }
      if (rc.changes.length) { setReview({ n, changes: rc.changes, accepted: false }); setWorking(""); return; }
      sendingNow.current = true;
      await sendGroup(deps, run, n, persist);
    } catch (e) { setErr(explainError(e)); }
    sendingNow.current = false;
    setWorking("");
  };

  // poll sent groups: wallet_getCallsStatus or the receipt, then the purchase events (status checks, never a resend)
  const inFlight = run?.groups.find((g) => g.status === "submitted" || g.status === "sending");
  const inFlightKey = inFlight ? `${inFlight.n}:${inFlight.status}` : "";
  useEffect(() => {
    if (!deps || !inFlightKey) return;
    let stop = false, timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = latestRun.current;
      const g = r?.groups.find((x) => x.status === "submitted" || x.status === "sending");
      if (!r || !g || stop) return;
      // "sending" with nobody waiting on the wallet is a reload mid-send: resolve it from events
      if (g.status === "sending" && sendingNow.current) { timer = setTimeout(tick, 4000); return; }
      try {
        const next = await checkGroup(deps, r, g.n, (x) => { if (!stop) persist(x); });
        if (next.groups.find((x) => x.n === g.n)?.status === "confirmed") p.onBought();
      } catch { /* RPC hiccup: the next tick reads again */ }
      if (!stop) timer = setTimeout(tick, 4000);
    };
    void tick();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [deps, inFlightKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkUnknown = async (n: number) => {
    if (!deps || !run) return;
    setWorking("Reading purchase events…");
    try { await checkGroup(deps, run, n, persist); } catch (e) { setErr(explainError(e)); }
    setWorking("");
  };
  const notSent = async (n: number) => {
    if (!deps || !run) return;
    setWorking("Checking the chain before marking it not sent…");
    try { await markNotSent(deps, run, n, persist); } catch (e) { setErr(explainError(e)); }
    setWorking("");
  };
  const replanRemaining = () => {
    if (!run || runBusy(run)) return;
    const left = remainingItems(run);
    setCart({ items: left, nextId: cart.nextId });
    persist(null); setAtomic(null); setReview(null); setErr("");
    setNote(left.length ? `${left.length} unbought item${left.length === 1 ? "" : "s"} back in the cart. Plan again to continue.` : "Every item was bought.");
  };

  const t = run ? runTotals(run) : null;
  const next = run ? nextGroup(run) : null;
  const editItem = items.find((i) => i.id === editing) ?? null;

  return (
    <section className="cart" aria-label="Several ornaments" data-testid="cart">
      {salesClosed && <p className="note flush" role="status">{closedNote} You can still build and preview a cart.</p>}

      {!run && <>
        <fieldset className="cart-count">
          <legend>How many ornaments?</legend>
          <div className="presets" role="group" aria-label="Quick amounts">
            {CART_PRESETS.map((n) => <button key={n} className={items.length === n ? "btn btn-small on" : "btn btn-small"} aria-pressed={items.length === n}
              disabled={!p.placementReady} onClick={() => resize(n)} data-testid={`preset-${n}`}>{n}</button>)}
          </div>
          <label className="count-input">Or enter 1 to {CART_MAX}
            <input inputMode="numeric" value={countText} onChange={(e) => setCountText(e.target.value.replace(/\D/g, "").slice(0, 3))}
              onBlur={() => { const n = Number(countText); if (n >= 1) resize(n); }} onKeyDown={(e) => { if (e.key === "Enter") { const n = Number(countText); if (n >= 1) resize(n); } }}
              aria-describedby="cart-note" data-testid="cart-count" />
          </label>
          <p id="cart-note" className="note flush" role="status">{p.placementReady ? note || "Each new item gets its own random free branch." : "Loading free branches…"}</p>
        </fieldset>

        {items.length > 0 && <>
          <details className="advanced bulk">
            <summary>Fill all items at once</summary>
            <BulkForm template={p.template} onApply={(f) => { setCart((c) => bulkFill(c, f)); setNote(`Applied to ${items.length} item${items.length === 1 ? "" : "s"}.`); }} />
          </details>
          <div className="row-between cart-head">
            <h3>Items <span className="num">{items.length}</span></h3>
            <button className="btn btn-small" disabled={!p.placementReady} onClick={() => setCart((c) => shuffleAll(c, p.occupied, { reserved: p.reserved }))} data-testid="shuffle-all">Shuffle all</button>
          </div>
          <ol className="cart-list" data-testid="cart-list">
            {items.map((it, k) => {
              const bad = problems.get(it.id);
              const open = editing === it.id;
              return <li key={it.id} className={bad ? "cart-item bad" : "cart-item"}>
                <button className="cart-row" aria-expanded={open} aria-controls={`edit-${it.id}`} aria-describedby={bad ? `bad-${it.id}` : undefined} onClick={() => { setEditing(open ? null : it.id); p.preview(open ? null : it); }} data-testid={`item-${k + 1}`}>
                  <OrnamentIcon kind={it.kind} color={it.color} size={28} />
                  <span className="cart-main"><span className="num">{k + 1}. Slot {it.slot}</span> · {KINDS[it.kind - 1].name}
                    <span className="cart-wish">{it.wish.trim() ? it.wish : "No wish yet"}</span></span>
                  <span className="cart-edit">{open ? "Close" : "Edit"}</span>
                </button>
                {bad && <p className="note flush err" id={`bad-${it.id}`}>{bad.map((b) => PROBLEM_TEXT[b]).join(" ")}</p>}
                {open && editItem && <ItemEditor id={`edit-${it.id}`} item={editItem} onChange={(patch) => { setCart((c) => updateItem(c, it.id, patch)); p.preview({ ...editItem, ...patch }); }}
                  shuffle={() => { const c2 = shuffleItem(cart, it.id, p.occupied, { reserved: p.reserved }); if (c2) { setCart(c2); p.preview(c2.items.find((x) => x.id === it.id)!); } else setNote("No other free branch is left."); }}
                  choose={() => p.choose(it.id)} picking={p.picking} preview={() => p.preview(editItem)}
                  remove={() => { setCart((c) => removeItem(c, it.id)); setEditing(null); p.preview(null); }} />}
              </li>;
            })}
          </ol>
        </>}
      </>}

      <section className="summary" aria-label="Cart summary" data-testid="cart-summary">
        <h3>Cart total</h3>
        <dl className="facts">
          <dt>Ornaments</dt><dd className="num">{run ? t!.items : items.length}{totals && !run ? ` (${[...totals.perKind].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${n} ${KINDS[k - 1].name.toLowerCase()}`).join(", ")})` : ""}</dd>
          <dt>Price</dt><dd className="num" data-testid="cart-total"><strong>{run ? formatEth(t!.value, 18) : totals ? formatEth(totals.total, 18) : "Reading prices…"}</strong> exact, sent per item</dd>
          <dt>Referrer</dt><dd>{p.referrer && validAddress(p.referrer) ? <><span className="mono">{short(p.referrer)}</span> on every item{run ? (run.refEligible ? ", eligible: 25% to them" : ", not eligible: 85% to gifts") : ""}</> : "None: 85% to the gift pool"}</dd>
          {run && <>
            <dt>Method</dt><dd data-testid="cart-mode">{run.mode === "atomic" ? `Atomic batches (EIP-5792), ${run.groups.length} group${run.groups.length === 1 ? "" : "s"}` : `${run.groups.length} single purchase${run.groups.length === 1 ? "" : "s"}, one wallet confirmation each`}</dd>
            <dt>Gas</dt><dd className="num" data-testid="cart-gas">{BigInt(t!.gas).toLocaleString("en-US")} gas incl. {LIMITS.marginPct.toString()}% margin; network fee up to {formatEth(t!.gasCost, 6)}</dd>
            <dt>Bought</dt><dd className="num" data-testid="cart-progress">{t!.bought} of {t!.items}</dd>
          </>}
        </dl>
        {run && balance != null && t && balance < t.value + t.gasCost - [0n, ...run.groups.filter((g) => g.status === "confirmed").flatMap((g) => g.items.map((i) => BigInt(i.value)))].reduce((a, b) => a + b) &&
          <p className="note flush warn" role="status">This wallet holds {formatEth(balance)}, less than the remaining price plus the maximum network fee.</p>}
        {atomic && run && <p className="note flush" data-testid="cart-capability">Wallet atomic batching on Ethereum: <strong>{atomic.status}</strong>.{run.mode === "atomic"
          ? " Each group buys all of its items or none of them."
          : " Your wallet cannot promise all-or-nothing batches, so each item is its own purchase that you confirm."}</p>}
        {run && <p className="note flush warn" data-testid="cart-risk">Partial completion risk: {run.mode === "atomic" ? "groups are separate transactions. If you stop, reject or a group fails, earlier groups stay bought and later ones are not." : "each purchase is final on its own. Stopping or a failure leaves the earlier items bought and the rest not."} Nothing is retried automatically.</p>}
      </section>

      {!run && <>
        <p className="note flush" role="status" id="plan-note">{planning ?? (err || (salesClosed ? closedNote : planReason) || `Plans groups of up to ${LIMITS.maxCallsPerGroup} purchases and simulates each one. Nothing is signed yet.`)}</p>
        <button className="btn btn-primary wide" disabled={!!planning || !!planReason || salesClosed} onClick={plan} aria-describedby="plan-note" data-testid="cart-plan">
          {salesClosed ? (p.tree ? "Sales closed" : "Sales status unavailable") : planning ? "Planning…" : `Plan purchase of ${items.length} ornament${items.length === 1 ? "" : "s"}`}
        </button>
      </>}

      {run && <section className="groups" aria-label="Purchase groups">
        <h3>Groups</h3>
        <ol className="group-list" data-testid="group-list">{run.groups.map((g) => <li key={g.n} className={`group ${g.status}`} data-testid={`group-${g.n}`}>
          <span className="num">{run.mode === "atomic" ? `Group ${g.n}: ${g.items.length} item${g.items.length === 1 ? "" : "s"}` : `Slot ${g.items[0]?.slot}`}</span>
          <span className="num hint">{formatEth(g.items.reduce((a, i) => a + BigInt(i.value), 0n), 18)} · {BigInt(g.gas).toLocaleString("en-US")} gas</span>
          <span className="group-status">{statusText[g.status]}</span>
          {g.message && <span className="note flush">{g.message}</span>}
          {g.status === "unknown" && <span className="row-gap">
            <button className="btn btn-small" onClick={() => checkUnknown(g.n)} disabled={!!working}>Check again</button>
            <button className="btn btn-small" onClick={() => notSent(g.n)} disabled={!!working}>My wallet shows nothing sent</button>
          </span>}
        </li>)}</ol>

        {review && <div className="card confirm" role="group" aria-label={`Confirm group ${review.n}`} data-testid="cart-review">
          {review.changes.length > 0 ? <>
            <h3>Changes since you planned</h3>
            <ul>{review.changes.map((c, i) => <li key={i}>{c.type === "slot" ? `Slot ${c.from} was taken. Use free slot ${c.to} instead.`
              : c.type === "already-yours" ? `Slot ${c.slot} already holds your ornament. It is dropped from this group.`
              : c.type === "referrer" ? (c.eligible ? "Your referrer is now eligible: 25% to them, 60% to gifts." : "Your referrer is no longer eligible: 85% to gifts.")
              : `No free branch for slot ${c.from}.`}</li>)}</ul>
            <div className="row-gap"><button className="btn btn-primary" onClick={acceptChanges} disabled={!!working} data-testid="accept-changes">Accept changes</button>
              <button className="btn" onClick={() => setReview(null)}>Not now</button></div>
          </> : <>
            {(() => { const g = run.groups.find((x) => x.n === review.n)!; return <>
              <h3>{run.mode === "atomic" ? `Buy group ${g.n} of ${run.groups.length}` : `Buy slot ${g.items[0].slot}`}</h3>
              <p className="note flush">{g.items.length} ornament{g.items.length === 1 ? "" : "s"} for <strong className="num">{formatEth(g.items.reduce((a, i) => a + BigInt(i.value), 0n), 18)}</strong> plus gas (about {BigInt(g.gas).toLocaleString("en-US")} gas). Slots {g.items.map((i) => i.slot).join(", ")}. Purchases are final and public.</p>
              <div className="row-gap"><button className="btn btn-primary" onClick={confirmSend} disabled={!!working || p.busy} data-testid="confirm-group">Confirm in wallet</button>
                <button className="btn" onClick={() => setReview(null)}>Not now</button></div>
            </>; })()}
          </>}
        </div>}

        <p className={err || run.stopped ? "note flush err" : "note flush"} role="status" data-testid="cart-status">{working || err || run.stopped || (next ? "" : "All groups confirmed.")}</p>
        {next && !review && !runBusy(run) && (!run.stopped || next.status === "rejected") &&
          <button className="btn btn-primary wide" onClick={() => startReview(next.n)} disabled={!!working || p.busy || salesClosed} data-testid="review-group">
            {next.status === "rejected" ? `Review group ${next.n} again` : run.mode === "atomic" ? `Review group ${next.n} of ${run.groups.length}` : `Review purchase ${next.n} of ${run.groups.length}`}
          </button>}
        {!runBusy(run) && (run.stopped || !next) && <button className="btn wide" onClick={replanRemaining} data-testid="replan">{next ? "Put unbought items back in the cart" : "Start a new cart"}</button>}
      </section>}
    </section>
  );
}

function KindSelect({ value, onChange, id }: { value: number; onChange: (k: number) => void; id: string }) {
  return <label htmlFor={id}>Type
    <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.name} · {k.eth} ETH</option>)}
    </select></label>;
}
function ColorPick({ value, onChange, name }: { value: string; onChange: (c: string) => void; name: string }) {
  return <fieldset className="colors"><legend>Colour</legend><div className="swatches">
    {SWATCHES.map(([hex, label]) => <label key={hex} className={value === hex ? "sw on" : "sw"} title={label}>
      <input type="radio" name={name} value={hex} checked={value === hex} onChange={() => onChange(hex)} className="sr-only" />
      <span className="sw-dot" style={{ background: hex }} aria-hidden="true" /><span className="sr-only">{label}</span></label>)}
    <label className="sw custom" title="Custom colour"><span className="sr-only">Custom colour</span><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /></label>
  </div></fieldset>;
}
function WishInput({ value, onChange, label }: { value: string; onChange: (w: string) => void; label: string }) {
  const bytes = utf8Bytes(value);
  return <label className="wish-field"><span className="label-line">{label} <span className="hint">{bytes}/{WISH_MAX_BYTES} bytes</span></span>
    <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={bytes > WISH_MAX_BYTES || value.trim() === ""} enterKeyHint="done" /></label>;
}

function ItemEditor({ id, item, onChange, shuffle, choose, picking, preview, remove }: {
  id: string; item: CartItem; onChange: (p: Partial<CartItem>) => void; shuffle: () => void; choose: () => void; picking: boolean; preview: () => void; remove: () => void;
}) {
  return <div className="item-editor" id={id}>
    <div className="placement-actions">
      <button className="btn btn-small" onClick={shuffle} disabled={picking}>Shuffle</button>
      <button className="btn btn-small" onClick={choose} disabled={picking}>{picking ? "Choosing…" : "Choose on tree"}</button>
      <button className="btn btn-small" onClick={preview}>Preview</button>
    </div>
    <KindSelect id={`${id}-kind`} value={item.kind} onChange={(kind) => onChange({ kind })} />
    <ColorPick name={`${id}-color`} value={item.color} onChange={(color) => onChange({ color })} />
    <WishInput label="Wish, public forever" value={item.wish} onChange={(wish) => onChange({ wish })} />
    <button className="link danger" onClick={remove}>Remove this item</button>
  </div>;
}

function BulkForm({ template, onApply }: { template: { kind: number; color: string; wish: string }; onApply: (f: { kind?: number; color?: string; wish?: string; onlyEmptyWishes?: boolean }) => void }) {
  const [kind, setKind] = useState(template.kind), [color, setColor] = useState(template.color), [wish, setWish] = useState(template.wish);
  const [what, setWhat] = useState({ kind: false, color: false, wish: true, onlyEmpty: false });
  const tooLong = utf8Bytes(wish) > WISH_MAX_BYTES;
  return <div className="bulk-form">
    <KindSelect id="bulk-kind" value={kind} onChange={setKind} />
    <ColorPick name="bulk-color" value={color} onChange={setColor} />
    <WishInput label="Wish" value={wish} onChange={setWish} />
    <div className="checks">
      <label><input type="checkbox" checked={what.kind} onChange={(e) => setWhat({ ...what, kind: e.target.checked })} /> Type</label>
      <label><input type="checkbox" checked={what.color} onChange={(e) => setWhat({ ...what, color: e.target.checked })} /> Colour</label>
      <label><input type="checkbox" checked={what.wish} onChange={(e) => setWhat({ ...what, wish: e.target.checked })} /> Wish</label>
      <label><input type="checkbox" checked={what.onlyEmpty} disabled={!what.wish} onChange={(e) => setWhat({ ...what, onlyEmpty: e.target.checked })} /> Only items without a wish</label>
    </div>
    <button className="btn wide" disabled={(!what.kind && !what.color && !what.wish) || (what.wish && (tooLong || !wish.trim()))} onClick={() => onApply({
      kind: what.kind ? kind : undefined, color: what.color ? color : undefined, wish: what.wish ? wish : undefined, onlyEmptyWishes: what.onlyEmpty,
    })} data-testid="bulk-apply">Apply to all items</button>
  </div>;
}
