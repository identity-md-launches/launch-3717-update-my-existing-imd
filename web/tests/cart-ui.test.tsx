// The cart panel in the DOM: presets, per-item edit and preview, bulk fill, validation, closed sales,
// and a persisted run shown after a reload (no network, no wallet).
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeState } from "../src/chain";
import type { Runtime } from "../src/config";
import { CartPanel } from "../src/cart/CartPanel";
import { EMPTY_CART, loadCart, saveCart, type Cart, type CartItem } from "../src/cart/model";
import { saveRun, type Run } from "../src/cart/engine";

vi.mock("../src/scene/TreeScene", () => ({ TreeScene: class {} }));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const PRICES = [1n, 2n, 3n, 5n, 8n, 12n, 20n].map((x) => x * 10n ** 15n);
const tree = { blockNumber: 1n, prices: PRICES, salesOpened: false, salesOpen: false, blockTime: 1n, deadline: 1798761600n, ornaments: [] } as unknown as TreeState;
const rt = { address: "0xB17540eB2fB03Ef710107B5815162463Ff017C1f", abi: [], chain: { id: 1, name: "Ethereum" }, manifest: {}, explorer: "https://etherscan.io" } as unknown as Runtime;
let root: Root, host: HTMLElement;
const previews: (CartItem | null)[] = [];
const chosen: string[] = [];
beforeEach(() => { localStorage.clear(); previews.length = 0; chosen.length = 0; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function Harness({ initialRun = null }: { initialRun?: Run | null }) {
  const [cart, setCartState] = useState<Cart>(() => loadCart());
  const setCart = (c: Cart | ((c: Cart) => Cart)) => setCartState((cur) => { const n = typeof c === "function" ? c(cur) : c; saveCart(n); return n; });
  const [run, setRun] = useState<Run | null>(initialRun);
  return <CartPanel rt={rt} client={{} as never} tree={tree} fixture={false} ready={false} isConnected={false} wrongChain={false} busy={false}
    occupied={new Set([0, 1, 2])} reserved={[3]} placementReady cart={cart} setCart={setCart} run={run} setRun={setRun}
    template={{ kind: 2, color: "#1f5fbf", wish: "Template wish" }} referrer="" refOk preview={(i) => previews.push(i)} choose={(id) => chosen.push(id)} picking={false} onBought={() => {}} />;
}
const $ = (sel: string) => host.querySelector<HTMLElement>(sel)!;
const click = (sel: string) => act(() => { $(sel).click(); });
const type = (el: HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement, v: string) => act(() => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
});

describe("cart panel", () => {
  it("fills 100 distinct free branches from the presets and resizes down", async () => {
    await act(async () => root.render(<Harness />));
    click("[data-testid=preset-100]");
    expect(host.querySelectorAll("[data-testid=cart-list] > li")).toHaveLength(100);
    const slots = loadCart().items.map((i) => i.slot);
    expect(new Set(slots).size).toBe(100);
    expect(slots.some((s) => s <= 3)).toBe(false);
    expect($("[data-testid=preset-100]").getAttribute("aria-pressed")).toBe("true");
    click("[data-testid=preset-5]");
    expect(host.querySelectorAll("[data-testid=cart-list] > li")).toHaveLength(5);
    // items copy the single-ornament draft: bell is the second kind, 0.002 ETH each
    expect($("[data-testid=cart-total]").textContent).toMatch(/^0\.01 ETH/);
  });

  it("edits one item's type, colour and wish and previews it on the tree", async () => {
    await act(async () => root.render(<Harness />));
    click("[data-testid=preset-5]");
    click("[data-testid=item-2]");
    expect(previews.at(-1)?.id).toBe(loadCart().items[1].id);
    const editor = host.querySelector(".item-editor")!;
    type(editor.querySelector("select")!, "7");
    type(editor.querySelector("textarea")!, "é".repeat(141));
    expect(host.textContent).toMatch(/Shorten the wish to 280 bytes or less/);
    type(editor.querySelector("textarea")!, "A warm home");
    const it = loadCart().items[1];
    expect([it.kind, it.wish]).toEqual([7, "A warm home"]);
    expect(previews.at(-1)).toMatchObject({ kind: 7, wish: "A warm home" });
    await act(async () => { [...editor.querySelectorAll("button")].find((b) => b.textContent === "Choose on tree")!.click(); });
    expect(chosen).toEqual([it.id]);
  });

  it("bulk fills every item and reports empty wishes before planning", async () => {
    await act(async () => root.render(<Harness />));
    click("[data-testid=preset-10]");
    const form = host.querySelector(".bulk-form")!;
    type(form.querySelector("textarea")!, "");
    // an empty bulk wish cannot be applied while Wish is ticked
    expect((form.querySelector("[data-testid=bulk-apply]") as HTMLButtonElement).disabled).toBe(true);
    type(form.querySelector("select")!, "5");
    type(form.querySelector("textarea")!, "Snow for all");
    // wish only by default, so per-item type and colour edits survive; tick Type to change it too
    const tick = (t: string) => [...form.querySelectorAll(".checks label")].find((l) => l.textContent?.trim().startsWith(t))!.querySelector("input")!;
    await act(async () => { tick("Type").click(); });
    click("[data-testid=bulk-apply]");
    expect(loadCart().items.every((i) => i.kind === 5 && i.wish === "Snow for all")).toBe(true);
  });

  it("keeps planning off while sales are closed or no wallet is connected", async () => {
    await act(async () => root.render(<Harness />));
    click("[data-testid=preset-1]");
    const plan = $("[data-testid=cart-plan]") as HTMLButtonElement;
    expect(plan.disabled).toBe(true);
    expect(plan.textContent).toBe("Sales closed");
    expect(host.textContent).toMatch(/You can still build and preview a cart/);
  });

  it("restores the cart and a run's progress after a reload, with no send button for a group in flight", async () => {
    saveCart({ ...EMPTY_CART, items: [{ id: "c1", slot: 10, kind: 1, color: "#c8102e", wish: "kept" }], nextId: 2 });
    const run: Run = {
      v: 1, id: "run-x", account: "0x1111111111111111111111111111111111111111", chainId: 1, contract: rt.address, mode: "atomic", referrer: "0x0000000000000000000000000000000000000000",
      refEligible: false, maxFeePerGas: "1000000000", createdAt: 0, groups: [
        { n: 1, gas: "1600000", status: "confirmed", bought: [10], items: [{ id: "c1", slot: 10, kind: 1, color: "#c8102e", wish: "kept", value: String(PRICES[0]), gas: "150000" }] },
        { n: 2, gas: "1600000", status: "submitted", callsId: "batch-2", bought: [], items: [{ id: "c2", slot: 11, kind: 1, color: "#c8102e", wish: "kept", value: String(PRICES[0]), gas: "150000" }] },
      ],
    };
    saveRun(run);
    await act(async () => root.render(<Harness initialRun={run} />));
    expect($("[data-testid=group-1]").textContent).toMatch(/Confirmed/);
    expect($("[data-testid=group-2]").textContent).toMatch(/Sent, waiting for confirmation/);
    expect($("[data-testid=cart-progress]").textContent).toBe("1 of 2");
    expect($("[data-testid=cart-risk]").textContent).toMatch(/Partial completion risk/);
    expect(host.querySelector("[data-testid=review-group]")).toBeNull();
    expect(host.querySelector("[data-testid=replan]")).toBeNull();
  });
});
