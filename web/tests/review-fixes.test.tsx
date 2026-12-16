// Review fixes: Find never reports a count without a tree snapshot, and Wishes names the route that credited a winner.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeState } from "../src/chain";
import type { Runtime } from "../src/config";
import { FindPanel, WishesPanel } from "../src/App";

vi.mock("../src/scene/TreeScene", () => ({ TreeScene: class {} }));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const AUTHOR = "0x2222222222222222222222222222222222222222";
const tree = (o: Partial<TreeState> = {}) => ({ blockNumber: 26634923n, wishCount: 1n, ornaments: [{ slot: 19, kind: 1, owner: AUTHOR, wish: "snow" }],
  wishes: [{ id: 1, slot: 19, author: AUTHOR, wish: "snow" }], winners: [1], settled: true, salesOpened: true, salesOpen: false, blockTime: 1n, deadline: 2n, ...o }) as unknown as TreeState;
const rt = { explorer: "https://etherscan.io" } as unknown as Runtime;
let root: Root, host: HTMLElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function search(t: TreeState | null, error: string | null, q: string) {
  await act(async () => { root.render(<FindPanel tree={t} error={error} acct={null} acctError={null} onRetry={() => {}} isConnected={false} go={() => {}} />); });
  const input = host.querySelector<HTMLInputElement>("input[type=search]")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, q); input.dispatchEvent(new Event("input", { bubbles: true })); });
  return host.querySelector("[data-testid=find-status]")?.textContent ?? "";
}

describe("Find status", () => {
  it("is unavailable, not zero, when the first read failed", async () => {
    const s = await search(null, "HTTP request failed", "1234");
    expect(s).toBe("Search unavailable. Refresh the mainnet data to try again.");
    expect(host.textContent).not.toMatch(/\d+ found/);
  });
  it("says it is reading while the first read is in flight", async () => {
    expect(await search(null, null, "1234")).toBe("Reading ornaments from Ethereum.");
  });
  it("counts at the snapshot block after a successful read", async () => {
    expect(await search(tree(), null, "19")).toBe("1 found at block 26634923.");
    expect(await search(tree(), null, "1234")).toBe("0 found at block 26634923.");
  });
  it("names the older block when the latest read failed", async () => {
    expect(await search(tree(), "HTTP 503", "snow")).toBe("1 found in the snapshot from block 26634923, before the failed read.");
  });
});

describe("Wishes winner label", () => {
  const label = async (t: TreeState) => {
    await act(async () => { root.render(<WishesPanel rt={rt} tree={t} error={null} go={() => {}} />); });
    return host.querySelector(".wish-list li.won .ok")?.textContent;
  };
  it("says owner-confirmed for a manual settlement", async () => {
    expect(await label(tree({ manual: { finalized: true } } as unknown as Partial<TreeState>))).toBe("owner-confirmed winner");
  });
  it("keeps verified for a signed settlement", async () => {
    expect(await label(tree())).toBe("verified winner");
  });
});
